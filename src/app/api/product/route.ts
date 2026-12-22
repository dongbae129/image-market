// import { NextApiRequest, NextApiResponse } from 'next';
import client from '@libs/server/client';
import { NextRequest, NextResponse } from 'next/server';
import {
  claimImages,
  dispatchImages,
  imageMessage,
  UploadConflict
} from '@libs/server/imageUploads';

import { checkActiveSession } from '@libs/server/userAccount';
import { dbNow } from '@libs/server/utils';
import { publishProductVersionInTransaction } from '@libs/server/productVersions';
export const GET = async (req: NextRequest) => {
  const searchParams = req.nextUrl.searchParams;
  const id = searchParams.get('id');
  const searchQuery = searchParams.get('search');
  try {
    if (!id)
      return NextResponse.json({
        ok: false,
        message: 'not have lastId'
      });
    let lastId = 0;
    lastId = +id.toString();

    const products = await client.product.findMany({
      take: 6,
      skip: lastId ? 1 : 0,
      ...(lastId && { cursor: { id: lastId } }),
      where: {
        moderationHiddenAt: null,
        status: 'READY',
        saleStatus: 'ACTIVE',
        ...(searchQuery
          ? {
              title: {
                contains: searchQuery.toString()
              }
            }
          : {})
      },
      select: {
        id: true,
        image: true,
        title: true,
        auth: true,
        ratio: true,
        description: true,
        commentsCount: true,
        likesCount: true,
        dominantColor: true,
        lqip: true,
        user: {
          select: {
            id: true,
            image: true,
            name: true
          }
        }
      }
    });
    return NextResponse.json({
      products
    });
  } catch (e) {
    console.error(e, 'product what error');
    return NextResponse.json(
      {
        ok: false,
        error: e
      },
      { status: 500 }
    );
  }
};
export const POST = async (req: NextRequest) => {
  const auth = await checkActiveSession();
  if (auth.checkError || !auth.userId) {
    return NextResponse.json(
      {
        ok: false,
        auth
      },
      {
        status: 401
      }
    );
  }
  const userId = Number(auth?.userId);

  const body = await req.json().catch(() => null);
  const { productAuth, title, hashtag, description, ratio, tempKey } =
    body ?? {};
  if (
    typeof title !== 'string' ||
    !title.trim() ||
    typeof description !== 'string' ||
    typeof hashtag !== 'string' ||
    typeof productAuth !== 'boolean' ||
    typeof tempKey !== 'string' ||
    !tempKey.startsWith('temp/') ||
    !Number.isFinite(Number(ratio)) ||
    Number(ratio) <= 0
  )
    return NextResponse.json(
      { ok: false, message: '상품 정보와 대표 이미지를 확인해주세요.' },
      { status: 400 }
    );
  const now = dbNow();
  const imageKey = tempKey.slice(5);
  try {
    const message = await client.$transaction(async (tx) => {
      const product = await tx.product.create({
        data: {
          image: imageKey,
          title: title.trim(),
          description,
          userId,
          auth: productAuth,
          status: 'PROCESSING',
          ratio: String(ratio),
          createdAt: now,
          updatedAt: now
        }
      });
      const productId = product.id;
      const upload = await claimImages(
        tx,
        userId,
        imageMessage('PRODUCT', productId, [tempKey])
      );
      if (productAuth)
        await publishProductVersionInTransaction(tx, { productId, imageKey });
      await tx.productHit.create({ data: { hit: 0, productId } });
      await tx.hashTag.create({ data: { hashtag, productId } });
      return upload;
    });
    const sent = await dispatchImages(message);
    return NextResponse.json({
      ok: true,
      type: 'product',
      id: message.feenId,
      imageFailed: !sent
    });
  } catch (error) {
    if (error instanceof UploadConflict)
      return NextResponse.json(
        { ok: false, message: error.message },
        { status: 409 }
      );
    console.error('Product create failed', error);
    return NextResponse.json(
      { ok: false, message: '상품 등록에 실패했습니다.' },
      { status: 500 }
    );
  }
};
