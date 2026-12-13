import { SendMessageCommand, SQSClient } from '@aws-sdk/client-sqs';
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
        ratio: true,
        title: true,
        description: true,
        auth: true,
        user: { select: sessionAccountSelect },
        hashtag: { select: { hashtag: true } },
        versions: {
          where: { status: 'ACTIVE' },
          select: { id: true }
        }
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

    if (existingProduct.status === 'PROCESSING') {
      return NextResponse.json(
        {
          ok: false,
          message: '이미지 처리 중인 상품은 잠시 후 수정할 수 있습니다.'
        },
        { status: 409 }
      );
    }

    const updatedProduct = await client.$transaction(async (tx) => {
      const product = await tx.product.update({
        where: { id: productId },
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

      return product;
    });

    if (body.tempKey && replacementImage) {
      const sqs = new SQSClient({ region: process.env.AWS_REGION });
      const s3Payloads = {
        feenId: productId,
        tempKeys: [
          {
            // Lambda 공통 이미지 처리 함수가 boardImageId.id를 읽으므로
            // 상품 이미지에도 현재 상품 ID를 전달한다.
            boardImageId: { id: productId },
            tempUrl: body.tempKey
          }
        ],
        tableType: 'PRODUCT'
      };

      try {
        await sqs.send(
          new SendMessageCommand({
            QueueUrl: process.env.AWS_SQS_QUEUE_URL!,
            MessageBody: JSON.stringify(s3Payloads)
          })
        );
      } catch (error) {
        await client.$transaction(async (tx) => {
          await tx.product.update({
            where: { id: productId },
            data: {
              image: existingProduct.image,
              ratio: existingProduct.ratio,
              title: existingProduct.title,
              description: existingProduct.description,
              auth: existingProduct.auth,
              status: existingProduct.status
            }
          });

          await tx.productVersion.updateMany({
            where: { productId, status: 'ACTIVE' },
            data: { status: 'TAKEN_DOWN' }
          });
          if (existingProduct.versions.length) {
            await tx.productVersion.updateMany({
              where: {
                id: {
                  in: existingProduct.versions.map((version) => version.id)
                }
              },
              data: { status: 'ACTIVE' }
            });
          }

          if (existingProduct.hashtag) {
            await tx.hashTag.upsert({
              where: { productId },
              update: { hashtag: existingProduct.hashtag.hashtag },
              create: {
                productId,
                hashtag: existingProduct.hashtag.hashtag
              }
            });
          } else {
            await tx.hashTag.deleteMany({ where: { productId } });
          }
        });
        throw error;
      }
    }

    return NextResponse.json({ ok: true, product: updatedProduct });
  } catch (error) {
    console.error('Product update failed:', error);
    return NextResponse.json(
      { ok: false, message: '상품 수정에 실패했습니다.' },
      { status: 500 }
    );
  }
}
