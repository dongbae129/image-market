import type { Prisma } from '@prisma/client';

export type CommentParent = 'product' | 'board';

export const publicProductParent = {
  status: 'READY',
  saleStatus: 'ACTIVE',
  moderationHiddenAt: null
} as const;

export const publicBoardParent = {
  deletionStatus: 'ACTIVE',
  moderationHiddenAt: null
} as const;

export const visibleComment = {
  moderationHiddenAt: null,
  authorDeletedAt: null
} as const;

export async function isPublicCommentParent(
  db: Pick<Prisma.TransactionClient, 'product' | 'board'>,
  kind: CommentParent,
  parentId: number
) {
  const parent =
    kind === 'product'
      ? await db.product.findFirst({
          where: { id: parentId, ...publicProductParent },
          select: { id: true }
        })
      : await db.board.findFirst({
          where: { id: parentId, ...publicBoardParent },
          select: { id: true }
        });
  return parent !== null;
}

// Comment writes and moderation all acquire this lock before examining targets.
export async function lockCommentParent(
  tx: Prisma.TransactionClient,
  kind: CommentParent,
  parentId: number
) {
  const rows =
    kind === 'product'
      ? await tx.$queryRaw<Array<{ id: number }>>`
          SELECT "id" FROM "Product" WHERE "id" = ${parentId} FOR NO KEY UPDATE
        `
      : await tx.$queryRaw<Array<{ id: number }>>`
          SELECT "id" FROM "Board" WHERE "id" = ${parentId} FOR NO KEY UPDATE
        `;
  return rows.length > 0;
}

export async function lockPublicCommentParent(
  tx: Prisma.TransactionClient,
  kind: CommentParent,
  parentId: number
) {
  return (
    (await lockCommentParent(tx, kind, parentId)) &&
    (await isPublicCommentParent(tx, kind, parentId))
  );
}

/** Reconcile the denormalized count after acquiring the parent lock. */
export async function refreshCommentCount(
  tx: Prisma.TransactionClient,
  kind: CommentParent,
  parentId: number
) {
  if (kind === 'product') {
    const count = await tx.chat.count({
      where: { productId: parentId, ...visibleComment }
    });
    await tx.product.update({
      where: { id: parentId },
      data: { commentsCount: count }
    });
    return count;
  }

  const count = await tx.boardChat.count({
    where: { boardId: parentId, ...visibleComment }
  });
  await tx.board.update({
    where: { id: parentId },
    data: { commentCount: count }
  });
  return count;
}
