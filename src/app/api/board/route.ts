import client from '@libs/server/client';
import { checkActiveSession } from '@libs/server/userAccount';

import { NextRequest, NextResponse } from 'next/server';
import { dbNow } from '@libs/server/utils';
import {
  claimImages,
  dispatchImages,
  imageMessage,
  UploadConflict
} from '@libs/server/imageUploads';
import { getPostsQuerySchema } from '@app/board/types/board';
import {
  boardCategories,
  parseBoardCategory,
  parseBoardPage
} from '@libs/search';
import { z } from 'zod';

export async function GET(request: NextRequest) {
  const pageLlimit = 7;
  try {
    const { searchParams } = new URL(request.url);
    const rawUserId = searchParams.get('userId');
    const rawCategory = searchParams.get('category');
    const category = parseBoardCategory(rawCategory);
    const requestedPage = parseBoardPage(searchParams.get('page'));
    if (
      (rawCategory !== null && category === null) ||
      searchParams.getAll('category').length > 1 ||
      requestedPage === null ||
      searchParams.getAll('page').length > 1
    )
      return NextResponse.json(
        { error: 'Invalid query parameters' },
        { status: 400 }
      );
    const userId = rawUserId === null ? null : Number(rawUserId);
    if (
      userId !== null &&
      (!Number.isInteger(userId) || userId <= 0 || userId > 2_147_483_647)
    )
      return NextResponse.json({ error: 'Invalid userId' }, { status: 400 });
    const parseResult = getPostsQuerySchema.safeParse({
      page: requestedPage,
      limit: pageLlimit
    });

    if (!parseResult.success) {
      return NextResponse.json(
        {
          error: 'Invalid query parameters',
          details: parseResult.error.flatten()
        },
        { status: 400 }
      );
    }

    const { page, limit } = parseResult.data;
    const skip = (page - 1) * limit;
    const where = {
      deletionStatus: 'ACTIVE',
      moderationHiddenAt: null,
      ...(category && { category: boardCategories[category].value }),
      ...(userId !== null && { userId })
    };

    // $transaction을 통해 데이터 목록 조회와 총 개수 조회를 일관성 있게 병렬 처리
    const [totalItems, boards] = await client.$transaction([
      client.board.count({ where }),
      client.board.findMany({
        where,
        take: limit,
        skip,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        include: {
          user: {
            select: {
              name: true
            }
          },
          images: {
            orderBy: { id: 'asc' },
            select: {
              image: true,
              status: true
            }
          },
          boardTag: {
            select: {
              hashtag: true
            }
          }
        }
      })
    ]);

    const totalPages = Math.ceil(totalItems / limit);

    return NextResponse.json({
      boards,
      meta: {
        page,
        limit,
        totalItems,
        totalPages: totalPages === 0 ? 1 : totalPages,
        hasNext: page < totalPages,
        hasPrev: page > 1
      }
    });
  } catch (error) {
    console.error('[GET /api/posts Error]:', error);
    return NextResponse.json(
      { error: 'Internal Server Error' },
      { status: 500 }
    );
  }
}

export const POST = async (req: NextRequest) => {
  const auth = await checkActiveSession();
  if (auth.checkError || !auth.userId)
    return NextResponse.json({ ok: false, auth }, { status: 401 });
  const parsed = z
    .object({
      title: z.string().trim().min(1),
      description: z.string().trim().min(1),
      hashtags: z.string(),
      category: z.string().optional(),
      urls: z
        .array(z.object({ url: z.string().min(1) }))
        .max(3)
        .refine(
          (items) =>
            new Set(items.map((item) => item.url)).size === items.length
        )
    })
    .safeParse(await req.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json(
      {
        ok: false,
        message: '게시글 정보와 첨부 이미지(최대 3장)를 확인해주세요.'
      },
      { status: 400 }
    );
  const { title, description, hashtags, category, urls } = parsed.data;
  const userId = Number(auth.userId);
  const now = dbNow();
  try {
    const message = await client.$transaction(async (tx) => {
      const board = await tx.board.create({
        data: {
          title,
          description,
          userId,
          category,
          createdAt: now,
          updatedAt: now
        }
      });
      const boardId = board.id;
      await tx.boardHit.create({ data: { hit: 0, boardId } });
      await tx.boardTag.create({ data: { boardId, hashtag: hashtags } });
      const images = await Promise.all(
        urls.map(({ url }) =>
          tx.boardImage.create({
            data: { boardId, image: url, status: 'PROCESSING' },
            select: { id: true }
          })
        )
      );
      return claimImages(
        tx,
        userId,
        imageMessage(
          'BOARD',
          boardId,
          urls.map(({ url }) => 'temp/' + url),
          images
        )
      );
    });
    const sent = await dispatchImages(message);
    return NextResponse.json({
      ok: true,
      message: 'create the board',
      type: 'board',
      id: message.feenId,
      imageFailed: !sent
    });
  } catch (error) {
    if (error instanceof UploadConflict)
      return NextResponse.json(
        { ok: false, message: error.message },
        { status: 409 }
      );
    console.error('Board create failed', error);
    return NextResponse.json(
      { ok: false, message: '게시글 등록에 실패했습니다.' },
      { status: 500 }
    );
  }
};
