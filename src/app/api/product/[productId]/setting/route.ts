import {
  claimImages,
  dispatchImages,
  imageMessage,
  UploadConflict
} from '@libs/server/imageUploads';
import { checkAuth } from '@libs/server/auth';
import {
  isActiveSessionAccount,
  sessionAccountSelect
} from '@libs/server/userAccount';
import client from '@libs/server/client';
import { NextRequest, NextResponse } from 'next/server';
import { publishProductVersionInTransaction } from '@libs/server/productVersions';

type UpdateProductBody = {
  title?: unknown;
  description?: unknown;
  hashtag?: unknown;
  productAuth?: unknown;
  tempKey?: unknown;
  replacingKey?: unknown;
  ratio?: unknown;
};

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ productId: string }> }
) {
  const auth = await checkAuth();
  if (auth.checkError || !auth.userId) {
    return NextResponse.json(
      { ok: false, message: '로그인이 필요합니다.' },
      { status: 401 }
    );
  }

  const productId = Number((await params).productId);
  if (!Number.isInteger(productId) || productId <= 0) {
    return NextResponse.json(
      { ok: false, message: '올바르지 않은 상품 ID입니다.' },
      { status: 400 }
    );
  }

  let body: UpdateProductBody;
  try {
    body = (await request.json()) as UpdateProductBody;
  } catch {
    return NextResponse.json(
      { ok: false, message: '수정 요청 형식이 올바르지 않습니다.' },
      { status: 400 }
    );
  }

  if (
    typeof body.title !== 'string' ||
    !body.title.trim() ||
    typeof body.description !== 'string' ||
    typeof body.hashtag !== 'string' ||
    typeof body.productAuth !== 'boolean'
  ) {
    return NextResponse.json(
      { ok: false, message: '상품 정보를 모두 입력해주세요.' },
      { status: 400 }
    );
  }
  const title = (body.title as string).trim();

  let replacementImage: string | undefined;
  if (body.tempKey !== undefined) {
    if (typeof body.tempKey !== 'string' || !body.tempKey.startsWith('temp/')) {
      return NextResponse.json(
        { ok: false, message: '이미지 업로드 키가 올바르지 않습니다.' },
        { status: 400 }
      );
    }

    replacementImage = body.tempKey.slice('temp/'.length);
    if (
      !replacementImage ||
      replacementImage.includes('/') ||
      replacementImage.includes('\\')
    ) {
      return NextResponse.json(
        { ok: false, message: '이미지 업로드 키가 올바르지 않습니다.' },
        { status: 400 }
      );
    }
    const ratio = Number(body.ratio);
    if (!Number.isFinite(ratio) || ratio <= 0) {
      return NextResponse.json(
        { ok: false, message: '이미지 비율이 올바르지 않습니다.' },
        { status: 400 }
      );
    }
  }

  try {
    const existingProduct = await client.product.findUnique({
      where: { id: productId },
      select: {
        id: true,
        userId: true,
        saleStatus: true,
        status: true,
        image: true,
        updatedAt: true,
        title: true,
        description: true,
        ratio: true,
        hashtag: { select: { hashtag: true } },
        versions: { where: { status: 'ACTIVE' }, select: { id: true } },
        auth: true,
        user: { select: sessionAccountSelect }
      }
    });

    if (!existingProduct) {
      return NextResponse.json(
        { ok: false, message: '상품을 찾을 수 없습니다.' },
        { status: 404 }
      );
    }

    if (existingProduct.userId !== Number(auth.userId)) {
      return NextResponse.json(
        { ok: false, message: '상품 소유자만 수정할 수 있습니다.' },
        { status: 403 }
      );
    }

    if (!isActiveSessionAccount(existingProduct.user, auth.sessionVersion))
      return NextResponse.json(
        { ok: false, message: '다시 로그인해주세요.' },
        { status: 401 }
      );

    if (existingProduct.saleStatus !== 'ACTIVE') {
      return NextResponse.json(
        { ok: false, message: '판매 중단된 상품은 수정할 수 없습니다.' },
        { status: 409 }
      );
    }

    if (existingProduct.status === 'FAILED' && !replacementImage)
      return NextResponse.json(
        { ok: false, message: '다시 등록할 이미지를 선택해주세요.' },
        { status: 400 }
      );
    if (
      body.replacingKey !== undefined &&
      (existingProduct.image !== body.replacingKey ||
        existingProduct.status !== 'PROCESSING')
    )
      return NextResponse.json(
        {
          ok: false,
          message: '처리 상태가 변경되었습니다. 새로고침 후 확인해주세요.'
        },
        { status: 409 }
      );
    if (
      existingProduct.status === 'PROCESSING' &&
      (!replacementImage || body.replacingKey !== existingProduct.image)
    ) {
      return NextResponse.json(
        {
          ok: false,
          message: '이미지 처리 중인 상품은 잠시 후 수정할 수 있습니다.'
        },
        { status: 409 }
      );
    }

    const { product: updatedProduct, message } = await client.$transaction(
      async (tx) => {
        const product = await tx.product.update({
          where: {
            id: productId,
            image: existingProduct.image,
            updatedAt: existingProduct.updatedAt,
            status: existingProduct.status,
            saleStatus: 'ACTIVE'
          },
          data: {
            title,
            description: body.description as string,
            auth: body.productAuth as boolean,
            ...(replacementImage
              ? {
                  image: replacementImage,
                  ratio: String(body.ratio),
                  status: 'PROCESSING'
                }
              : {})
          }
        });

        await tx.hashTag.upsert({
          where: { productId },
          update: { hashtag: body.hashtag as string },
          create: { productId, hashtag: body.hashtag as string }
        });

        if (body.productAuth) {
          if (!existingProduct.auth || replacementImage) {
            await publishProductVersionInTransaction(tx, {
              productId,
              imageKey: replacementImage ?? existingProduct.image
            });
          }
        } else if (existingProduct.auth) {
          await tx.productVersion.updateMany({
            where: { productId, status: 'ACTIVE' },
            data: { status: 'RETIRED' }
          });
        }

        const message = replacementImage
          ? await claimImages(
              tx,
              existingProduct.userId,
              imageMessage('PRODUCT', productId, ['temp/' + replacementImage])
            )
          : null;
        return { product, message };
      }
    );
    const sent = message
      ? await dispatchImages(message, existingProduct)
      : true;
    if (!sent && existingProduct.status === 'READY')
      return NextResponse.json(
        {
          ok: false,
          message:
            '이미지 전송에 실패해 이전 상품을 복원했습니다. 입력한 내용으로 다시 시도해주세요.'
        },
        { status: 503 }
      );
    return NextResponse.json({
      ok: true,
      product: sent ? updatedProduct : { ...updatedProduct, status: 'FAILED' },
      imageFailed: !sent
    });
  } catch (error) {
    if (error instanceof UploadConflict)
      return NextResponse.json(
        { ok: false, message: error.message },
        { status: 409 }
      );
    console.error('Product update failed:', error);
    return NextResponse.json(
      { ok: false, message: '상품 수정에 실패했습니다.' },
      { status: 500 }
    );
  }
}
