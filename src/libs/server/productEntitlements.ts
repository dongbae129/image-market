import { Prisma, ProductEntitlement } from '@prisma/client';
import client from '@libs/server/client';
import { lockCommentParent } from './commentVisibility';

export type ProductPaymentType = 'COIN' | 'BONUS_COUPON';

export class ProductPurchaseError extends Error {
  constructor(
    public readonly code:
      | 'PRODUCT_UNAVAILABLE'
      | 'SELLER_DELETION_PENDING'
      | 'INSUFFICIENT_BALANCE'
      | 'IDEMPOTENCY_CONFLICT',
    message: string
  ) {
    super(message);
    this.name = 'ProductPurchaseError';
  }
}

const paymentAmount = (paymentType: ProductPaymentType) =>
  paymentType === 'COIN' ? 10 : 1;

const purchasableVersion = (productId: number, productVersionId: number) =>
  ({
    id: productVersionId,
    productId,
    status: 'ACTIVE',
    product: {
      auth: true,
      status: 'READY',
      saleStatus: 'ACTIVE',
      moderationHiddenAt: null
    }
  }) satisfies Prisma.ProductVersionWhereInput;

const unavailable = () =>
  new ProductPurchaseError(
    'PRODUCT_UNAVAILABLE',
    '현재 구매할 수 없는 Pro 상품입니다.'
  );

export async function getProductPurchaseInfo({
  userId,
  productId,
  productVersionId
}: {
  userId: number;
  productId: number;
  productVersionId: number;
}) {
  const version = await client.productVersion.findFirst({
    where: purchasableVersion(productId, productVersionId),
    select: {
      id: true,
      product: {
        select: {
          user: {
            select: { deletionStatus: true, delete: true, deletedAt: true }
          }
        }
      }
    }
  });

  if (!version) throw unavailable();
  const entitlement = await client.productEntitlement.findUnique({
    where: {
      userId_productVersionId: { userId, productVersionId }
    },
    select: { id: true }
  });

  if (
    !entitlement &&
    (version.product.user.delete ||
      version.product.user.deletionStatus !== 'ACTIVE' ||
      version.product.user.deletedAt)
  ) {
    throw new ProductPurchaseError(
      'SELLER_DELETION_PENDING',
      '탈퇴 신청 계정의 상품은 구매할 수 없습니다.'
    );
  }

  return { coinCost: 10, couponCost: 1, owned: Boolean(entitlement) };
}

export async function purchaseProductVersion({
  userId,
  sessionVersion = 0,
  productId,
  productVersionId,
  paymentType,
  idempotencyKey
}: {
  userId: number;
  sessionVersion?: number;
  productId: number;
  productVersionId: number;
  paymentType: ProductPaymentType;
  idempotencyKey: string;
}): Promise<{ entitlement: ProductEntitlement; charged: boolean }> {
  const existing = await client.productEntitlement.findUnique({
    where: {
      userId_productVersionId: { userId, productVersionId }
    }
  });
  if (existing) return { entitlement: existing, charged: false };

  const reusedKey = await client.productEntitlement.findUnique({
    where: {
      userId_idempotencyKey: { userId, idempotencyKey }
    }
  });
  if (reusedKey) {
    if (reusedKey.productVersionId === productVersionId) {
      return { entitlement: reusedKey, charged: false };
    }
    throw new ProductPurchaseError(
      'IDEMPOTENCY_CONFLICT',
      '요청 키가 다른 구매에 이미 사용되었습니다.'
    );
  }

  const amountPaid = paymentAmount(paymentType);
  try {
    const entitlement = await client.$transaction(async (tx) => {
      const candidate = await tx.productVersion.findFirst({
        where: purchasableVersion(productId, productVersionId),
        select: { product: { select: { userId: true } } }
      });
      if (!candidate) throw unavailable();
      const sellerId = candidate.product.userId;
      await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${sellerId} FOR UPDATE`;
      const seller = await tx.user.findUnique({
        where: { id: sellerId },
        select: { deletionStatus: true, delete: true, deletedAt: true }
      });
      if (
        !seller ||
        seller.delete ||
        seller.deletionStatus !== 'ACTIVE' ||
        seller.deletedAt
      ) {
        throw new ProductPurchaseError(
          'SELLER_DELETION_PENDING',
          '탈퇴 신청 계정의 상품은 구매할 수 없습니다.'
        );
      }

      // Use the same product lock as moderation before authorizing the debit.
      if (!(await lockCommentParent(tx, 'product', productId)))
        throw unavailable();
      const version = await tx.productVersion.findFirst({
        where: purchasableVersion(productId, productVersionId),
        select: { product: { select: { title: true, userId: true } } }
      });
      if (!version || version.product.userId !== sellerId) throw unavailable();

      const debit = await tx.user.updateMany({
        where:
          paymentType === 'COIN'
            ? {
                id: userId,
                delete: false,
                deletionStatus: 'ACTIVE',
                deletedAt: null,
                sessionVersion,
                coin: { gte: amountPaid }
              }
            : {
                id: userId,
                delete: false,
                deletionStatus: 'ACTIVE',
                deletedAt: null,
                sessionVersion,
                bonusCoupon: { gte: amountPaid }
              },
        data:
          paymentType === 'COIN'
            ? { coin: { decrement: amountPaid } }
            : { bonusCoupon: { decrement: amountPaid } }
      });
      if (debit.count !== 1) {
        throw new ProductPurchaseError(
          'INSUFFICIENT_BALANCE',
          paymentType === 'COIN'
            ? '코인이 부족합니다.'
            : '보너스 쿠폰이 부족합니다.'
        );
      }

      return tx.productEntitlement.create({
        data: {
          userId,
          productVersionId,
          titleAtPurchase: version.product.title,
          paymentType,
          amountPaid,
          idempotencyKey
        }
      });
    });

    return { entitlement, charged: true };
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      const winner = await client.productEntitlement.findUnique({
        where: {
          userId_productVersionId: { userId, productVersionId }
        }
      });
      if (winner) return { entitlement: winner, charged: false };

      const keyOwner = await client.productEntitlement.findUnique({
        where: { userId_idempotencyKey: { userId, idempotencyKey } }
      });
      if (keyOwner) {
        throw new ProductPurchaseError(
          'IDEMPOTENCY_CONFLICT',
          '요청 키가 다른 구매에 이미 사용되었습니다.'
        );
      }
    }
    throw error;
  }
}
