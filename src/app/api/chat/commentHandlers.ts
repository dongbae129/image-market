import type { Prisma } from '@prisma/client';
import { type NextRequest, NextResponse } from 'next/server';
import client from '@libs/server/client';
import {
  type CommentParent,
  isPublicCommentParent,
  lockPublicCommentParent,
  publicBoardParent,
  publicProductParent,
  refreshCommentCount,
  visibleComment
} from '@libs/server/commentVisibility';
import { checkActiveSession } from '@libs/server/userAccount';
import { dbNow } from '@libs/server/utils';

const PAGE_SIZE = 3;
const MAX_DESCRIPTION_LENGTH = 2000;
const MAX_PRISMA_ID = 2_147_483_647;
const sortOrder: Prisma.ChatOrderByWithRelationInput[] = [
  { createdAt: 'desc' },
  { id: 'desc' }
];
const commentSelect = {
  id: true,
  description: true,
  moderationVersion: true,
  createdAt: true,
  updatedAt: true,
  userId: true,
  user: { select: { name: true, image: true, deletionStatus: true } }
} as const;

type CommentPosition = { id: number; createdAt: Date };

function parseId(value: string) {
  if (!/^[0-9]+$/.test(value)) return null;
  const id = Number(value);
  return Number.isInteger(id) && id > 0 && id <= MAX_PRISMA_ID ? id : null;
}

function encodeCursor(
  kind: CommentParent,
  parentId: number,
  row: CommentPosition
) {
  const key = [kind, parentId, row.id, row.createdAt.toISOString()];
  return Buffer.from(JSON.stringify(key)).toString('base64url');
}

function decodeCursor(value: string, kind: CommentParent, parentId: number) {
  if (value.length > 128 || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
  try {
    const key: unknown = JSON.parse(Buffer.from(value, 'base64url').toString());
    if (!Array.isArray(key) || key.length !== 4) return null;
    const [cursorKind, cursorParent, id, iso] = key;
    if (
      cursorKind !== kind ||
      cursorParent !== parentId ||
      typeof id !== 'number' ||
      parseId(String(id)) === null ||
      typeof iso !== 'string'
    ) {
      return null;
    }
    const createdAt = new Date(iso);
    return createdAt.toISOString() === iso ? { id, createdAt } : null;
  } catch {
    return null;
  }
}

function failure(status: number, message: string) {
  return NextResponse.json({ ok: false, message }, { status });
}

function parentNotFound() {
  return failure(404, '게시물 또는 상품을 찾을 수 없습니다.');
}

function anonymizeComment<
  T extends {
    userId: number;
    user: { name: string | null; image: string | null; deletionStatus: string };
  }
>(comment: T) {
  if (['FINALIZING', 'COMPLETED'].includes(comment.user.deletionStatus)) {
    return {
      ...comment,
      userId: null,
      user: { name: '[deleted] 사용자', image: null }
    };
  }
  return comment;
}

export async function listComments(
  req: NextRequest,
  kind: CommentParent,
  rawParentId: string
) {
  const parentId = parseId(rawParentId);
  if (parentId === null)
    return failure(400, '잘못된 게시물 또는 상품 ID입니다.');
  const params = req.nextUrl.searchParams;
  const cursor = params.get('cursor') ?? params.get('comment');
  const pageSize =
    kind === 'product' &&
    (cursor === null || cursor === '0') &&
    params.get('preview') === '1'
      ? 1
      : PAGE_SIZE;
  let position: CommentPosition | null = null;
  let legacyId: number | null = null;
  if (cursor !== null && cursor !== '0') {
    legacyId = parseId(cursor);
    if (legacyId === null) {
      position = decodeCursor(cursor, kind, parentId);
      if (!position) return failure(400, '잘못된 댓글 커서입니다.');
    }
  }

  try {
    if (!(await isPublicCommentParent(client, kind, parentId))) {
      return parentNotFound();
    }
    if (legacyId !== null) {
      // Old clients provide only an ID. Resolve its timestamp within this parent.
      const anchor =
        kind === 'product'
          ? await client.chat.findFirst({
              where: { productId: parentId, id: legacyId },
              select: { createdAt: true }
            })
          : await client.boardChat.findFirst({
              where: { boardId: parentId, id: legacyId },
              select: { createdAt: true }
            });
      if (!anchor)
        return NextResponse.json({ ok: true, comments: [], nextCursor: null });
      position = { id: legacyId, createdAt: anchor.createdAt };
    }

    const where = {
      ...visibleComment,
      ...(position && {
        OR: [
          { createdAt: { lt: position.createdAt } },
          { createdAt: position.createdAt, id: { lt: position.id } }
        ]
      })
    };
    const page =
      kind === 'product'
        ? await client.chat.findMany({
            where: {
              ...where,
              productId: parentId,
              product: publicProductParent
            },
            select: { ...commentSelect, productId: true },
            orderBy: sortOrder,
            take: pageSize + 1
          })
        : await client.boardChat.findMany({
            where: { ...where, boardId: parentId, board: publicBoardParent },
            select: { ...commentSelect, boardId: true },
            orderBy: sortOrder,
            take: pageSize + 1
          });
    const comments = page.slice(0, pageSize);
    const nextCursor =
      page.length > pageSize
        ? encodeCursor(kind, parentId, comments[pageSize - 1])
        : null;
    return NextResponse.json({
      ok: true,
      comments: comments.map((comment) => anonymizeComment(comment)),
      nextCursor
    });
  } catch (error) {
    console.error('Failed to list comments', error);
    return failure(500, '댓글을 불러오지 못했습니다.');
  }
}

async function readDescription(
  req: NextRequest,
  field: 'description' | 'chat'
) {
  const body: unknown = await req.json().catch(() => null);
  if (!body || typeof body !== 'object' || !(field in body)) return null;
  const value = (body as Record<string, unknown>)[field];
  if (typeof value !== 'string' || value.length > MAX_DESCRIPTION_LENGTH) {
    return null;
  }
  return value.trim() || null;
}

async function withCommentWrite(
  kind: CommentParent,
  parentId: number,
  write: (tx: Prisma.TransactionClient, userId: number) => Promise<NextResponse>
) {
  try {
    const auth = await checkActiveSession();
    const userId = auth.checkError ? null : parseId(auth.userId);
    if (userId === null) return failure(401, '로그인이 필요합니다.');
    return await client.$transaction(async (tx) => {
      if (!(await lockPublicCommentParent(tx, kind, parentId))) {
        return parentNotFound();
      }
      return write(tx, userId);
    });
  } catch (error) {
    console.error('Failed to write a comment', error);
    return failure(500, '댓글을 저장하지 못했습니다.');
  }
}

export async function createComment(
  req: NextRequest,
  kind: CommentParent,
  rawParentId: string
) {
  const parentId = parseId(rawParentId);
  if (parentId === null)
    return failure(400, '잘못된 게시물 또는 상품 ID입니다.');
  const description = await readDescription(
    req,
    kind === 'product' ? 'description' : 'chat'
  );
  if (description === null)
    return failure(400, '댓글을 1~2000자로 입력해 주세요.');

  return withCommentWrite(kind, parentId, async (tx, userId) => {
    const restriction = await tx.moderationAudit.findFirst({
      where: {
        authorId: userId,
        action: 'COMMENT_RESTRICTION',
        revokedAt: null,
        restrictedUntil: { gt: new Date() }
      },
      select: { id: true }
    });
    if (restriction) return failure(403, '댓글 작성이 제한된 계정입니다.');
    const now = dbNow();
    const data = { description, userId, createdAt: now, updatedAt: now };
    const chat =
      kind === 'product'
        ? await tx.chat.create({
            data: { ...data, productId: parentId },
            select: { ...commentSelect, productId: true }
          })
        : await tx.boardChat.create({
            data: { ...data, boardId: parentId },
            select: { ...commentSelect, boardId: true }
          });
    const commentCount = await refreshCommentCount(tx, kind, parentId);
    return NextResponse.json({ ok: true, chat, commentCount });
  });
}

export async function changeComment(
  req: NextRequest,
  method: 'PATCH' | 'DELETE',
  kind: CommentParent,
  rawParentId: string,
  rawCommentId: string
) {
  const parentId = parseId(rawParentId);
  const commentId = parseId(rawCommentId);
  if (parentId === null || commentId === null) {
    return failure(400, '잘못된 게시물, 상품 또는 댓글 ID입니다.');
  }
  const description =
    method === 'PATCH' ? await readDescription(req, 'description') : null;
  if (method === 'PATCH' && description === null) {
    return failure(400, '댓글을 1~2000자로 입력해 주세요.');
  }

  return withCommentWrite(kind, parentId, async (tx, userId) => {
    const where = {
      id: commentId,
      ...(method === 'PATCH' ? visibleComment : { authorDeletedAt: null })
    };
    const productWhere = { ...where, productId: parentId };
    const boardWhere = { ...where, boardId: parentId };
    const select = {
      userId: true,
      moderationHiddenAt: true,
      description: true,
      moderationVersion: true
    } as const;
    const target =
      kind === 'product'
        ? await tx.chat.findFirst({ where: productWhere, select })
        : await tx.boardChat.findFirst({ where: boardWhere, select });
    if (!target || (target.moderationHiddenAt && target.userId !== userId)) {
      return failure(404, '댓글을 찾을 수 없습니다.');
    }
    if (target.userId !== userId) {
      return failure(403, '댓글 작성자만 수정하거나 삭제할 수 있습니다.');
    }

    const now = dbNow();
    const update = async (data: Prisma.ChatUpdateManyMutationInput) =>
      kind === 'product'
        ? tx.chat.updateMany({ where: { ...productWhere, userId }, data })
        : tx.boardChat.updateMany({ where: { ...boardWhere, userId }, data });

    if (description !== null) {
      if (description === target.description)
        return NextResponse.json({ ok: true });
      const edited = await update({
        description,
        updatedAt: now,
        moderationVersion: { increment: 1 }
      });
      if (edited.count === 0) return failure(404, '댓글을 찾을 수 없습니다.');
      return NextResponse.json({ ok: true });
    }

    const reportTarget = {
      targetType: kind === 'product' ? 'PRODUCT_COMMENT' : 'BOARD_COMMENT',
      targetId: commentId
    } as const;
    const deleted = await update({ authorDeletedAt: now, updatedAt: now });
    if (deleted.count === 0) return failure(404, '댓글을 찾을 수 없습니다.');
    await tx.moderationReport.updateMany({
      where: reportTarget,
      data: { targetAuthorDeleted: true }
    });
    const commentCount = await refreshCommentCount(tx, kind, parentId);
    return NextResponse.json({ ok: true, commentCount });
  });
}
