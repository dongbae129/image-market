import { dbNow } from '@libs/server/utils';
import client from '@libs/server/client';
import { checkActiveSession } from '@libs/server/userAccount';
import { NextRequest, NextResponse } from 'next/server';

type Props = {
  params: {
    boardId: string;
  };
};
export const GET = async (req: NextRequest, { params }: Props) => {
  const { boardId } = params;
  const searchParams = req.nextUrl.searchParams;
  const pageParamId = searchParams.get('comment');
  if (!boardId || !pageParamId)
    return NextResponse.json(
      {
        ok: false,
        message: 'not comments'
      },
      {
        status: 401
      }
    );
  const lastId = Number(pageParamId);

  try {
    const board = await client.board.findFirst({
      where: { id: Number(boardId), deletionStatus: 'ACTIVE' },
      select: { id: true }
    });
    if (!board)
      return NextResponse.json(
        { ok: false, message: '게시글을 찾을 수 없습니다.' },
        { status: 404 }
      );

    const comments = await client.boardChat.findMany({
      take: 3,
      skip: lastId ? 1 : 0,
      ...(lastId && {
        cursor: {
          id: lastId
        }
      }),
      where: {
        boardId: +boardId
      },
      include: {
        user: {
          select: {
            name: true,
            image: true,
            deletionStatus: true
          }
        }
      },
      orderBy: {
        createdAt: 'desc'
      }
    });
    return NextResponse.json({
      ok: true,
      comments: comments.map((comment) =>
        comment.user.deletionStatus === 'COMPLETED' ||
        comment.user.deletionStatus === 'FINALIZING'
          ? { ...comment, user: { name: '[deleted] 사용자', image: null } }
          : comment
      )
    });
  } catch (error) {
    console.error(error, 'chat/boardId Post');
    return NextResponse.json(
      {
        ok: false,
        message: 'board chat fail'
      },
      {
        status: 500
      }
    );
  }
};
export const POST = async (req: NextRequest, { params }: Props) => {
  const { boardId } = params;
  if (!boardId)
    return NextResponse.json({
      ok: false,
      message: 'not comments'
    });
  const body = await req.json();
  const chatQuery = body.chat;
  if (!chatQuery || chatQuery === '')
    return NextResponse.json({
      ok: false,
      message: 'need to any chat'
    });

  const auth = await checkActiveSession();
  if (auth.checkError)
    return NextResponse.json(
      {
        ok: false,
        auth
      },
      {
        status: 401
      }
    );
  const userId = Number(auth.userId);

  try {
    const board = await client.board.findFirst({
      where: { id: Number(boardId), deletionStatus: 'ACTIVE' },
      select: { id: true }
    });
    if (!board)
      return NextResponse.json(
        { ok: false, message: '게시글을 찾을 수 없습니다.' },
        { status: 404 }
      );

    const now = dbNow();
    const chat = await client.boardChat.create({
      data: {
        description: chatQuery,
        userId,
        boardId: +boardId.toString(),
        createdAt: now,
        updatedAt: now
      }
      // include: {
      //   user: {
      //     select: {
      //       name: true
      //     }
      //   }
      // }
    });
    return NextResponse.json({
      ok: true,
      chat
    });
  } catch (error) {
    console.error(error, `/api/chat/[${boardId}], post, create chat error`);
    return NextResponse.json(
      {
        ok: false,
        meesage: 'board chat fail'
      },
      {
        status: 500
      }
    );
  }
};
