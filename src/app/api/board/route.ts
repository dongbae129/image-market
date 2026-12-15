import client from '@libs/server/client';
import { checkActiveSession } from '@libs/server/userAccount';

import { NextRequest, NextResponse } from 'next/server';
import { dbNow } from '@libs/server/utils';
import { SQSClient, SendMessageCommand } from '@aws-sdk/client-sqs';
import { getPostsQuerySchema } from '@app/board/types/board';
import {
  boardCategories,
  parseBoardCategory,
  parseBoardPage
} from '@libs/search';
import {
  createStorageCleanupJob,
  dispatchStorageCleanupJob
} from '@libs/server/storageCleanup';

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
  let createdBoardId: number | undefined;
  let createdBoardImageIds: number[] = [];
  let uploadedTempKeys: string[] = [];
  try {
    const body = await req.json();

    const auth = await checkActiveSession();

    if (auth?.checkError) {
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
    if (auth.userId) {
      const userId = Number(auth.userId);

      const { title, description, hashtags: boardtag, category } = body;
      if (title === '' || description === '')
        return NextResponse.json(
          {
            ok: false,
            error: 'input board informations'
          },
          {
            status: 401
          }
        );
      const now = dbNow();
      const result = await client.$transaction(async (tx) => {
        const board = await tx.board
          .create({
            data: {
              title,
              description,
              userId,
              category,
              createdAt: now,
              updatedAt: now
            }
          })
          .catch((error) => {
            throw new Error(`BOARD CREATE FAIL | ${error.message}`, {
              cause: error
            });
          });
        await Promise.all([
          tx.boardHit
            .create({
              data: {
                hit: 0,
                boardId: board.id
              }
            })
            .catch((error) => {
              throw new Error(`BOARDHIT FAIL | ${error.message}`, {
                cause: error
              });
            }),
          tx.boardTag
            .create({
              data: {
                boardId: board.id,
                hashtag: boardtag
              }
            })
            .catch((error) => {
              throw new Error(`BOARDTAG FAIL | ${error.message}`, {
                cause: error
              });
            })
        ]);

        const boardImageIds = await Promise.all(
          body.urls.map(async (v: { url: string }) => {
            const boardImageId = await tx.boardImage
              .create({
                data: {
                  boardId: board.id,
                  image: v.url,
                  status: 'PROCESSING'
                },
                select: {
                  id: true
                }
              })
              .catch((error) => {
                throw new Error(`BOARDIMAGE FAIL | ${error.message}`, {
                  cause: error
                });
              });
            return {
              boardImageId,
              tempUrl: `temp/${v.url}`
            };
          })
        );
        return { board, boardImageIds };
      });
      const { board, boardImageIds } = result;
      if (boardImageIds.length) {
        createdBoardId = board.id;
        createdBoardImageIds = boardImageIds.map(
          (item) => item.boardImageId.id
        );
        uploadedTempKeys = boardImageIds.map((item) => item.tempUrl);
        const sqs = new SQSClient({ region: process.env.AWS_REGION });
        const s3Payloads = {
          feenId: board.id,
          tempKeys: boardImageIds,
          tableType: 'BOARD'
        };
        await sqs.send(
          new SendMessageCommand({
            QueueUrl: process.env.AWS_SQS_QUEUE_URL!,
            MessageBody: JSON.stringify(s3Payloads)
          })
        );
      }
      return NextResponse.json({
        ok: true,
        message: 'create the board',
        type: 'board',
        id: board.id
      });
    }
  } catch (error) {
    if (error instanceof Error) {
      console.error(error);
    }
    if (createdBoardId && createdBoardImageIds.length) {
      await client.boardImage
        .updateMany({
          where: {
            boardId: createdBoardId,
            id: { in: createdBoardImageIds },
            status: 'PROCESSING'
          },
          data: { status: 'FAILED' }
        })
        .catch((statusError) => {
          console.error('Board image status update failed:', statusError);
        });
    }
    if (uploadedTempKeys.length) {
      try {
        const cleanupJob = await client.$transaction((tx) =>
          createStorageCleanupJob(tx, {
            baseKeys: [],
            temporaryKeys: uploadedTempKeys
          })
        );
        if (cleanupJob) await dispatchStorageCleanupJob(cleanupJob.id);
      } catch (cleanupError) {
        console.error('Could not record Board upload cleanup:', cleanupError);
      }
    }

    return NextResponse.json(
      {
        ok: false,
        message: (error as Error).message
      },
      {
        status: 500
      }
    );
  }
};
