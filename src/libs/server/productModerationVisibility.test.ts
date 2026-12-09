/** @jest-environment node */

import client from './client';
import { getProductDownload } from './productDownloads';
import { purchaseProductVersion } from './productEntitlements';

jest.mock('./client', () => ({
  __esModule: true,
  default: {
    $transaction: jest.fn(),
    product: { findUnique: jest.fn() },
    productVersion: { findFirst: jest.fn() },
    productEntitlement: { findUnique: jest.fn() }
  }
}));

beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(client.product.findUnique).mockResolvedValue({
    title: '작품',
    image: 'example.jpg',
    auth: false,
    status: 'READY',
    saleStatus: 'ACTIVE',
    moderationHiddenAt: new Date('2026-12-07T00:00:00Z')
  } as never);
});

test('rechecks availability under the product lock before debiting a purchase', async () => {
  const tx = {
    $queryRaw: jest.fn().mockResolvedValue([{ id: 42 }]),
    productVersion: {
      findFirst: jest
        .fn()
        .mockResolvedValueOnce({ product: { userId: 12 } })
        .mockResolvedValueOnce(null)
    },
    user: {
      findUnique: jest.fn().mockResolvedValue({ deletionStatus: 'ACTIVE' }),
      updateMany: jest.fn()
    },
    productEntitlement: { create: jest.fn() }
  };
  jest
    .mocked(client.$transaction)
    .mockImplementation((callback) =>
      (callback as unknown as (transaction: typeof tx) => Promise<unknown>)(tx)
    );
  await expect(
    purchaseProductVersion({
      userId: 5,
      productId: 42,
      productVersionId: 9,
      paymentType: 'COIN',
      idempotencyKey: 'purchase-9'
    })
  ).rejects.toMatchObject({ code: 'PRODUCT_UNAVAILABLE' });
  expect(tx.$queryRaw).toHaveBeenCalledTimes(2);
  expect(tx.productVersion.findFirst).toHaveBeenCalledTimes(2);
  expect(tx.user.updateMany).not.toHaveBeenCalled();
  expect(tx.productEntitlement.create).not.toHaveBeenCalled();
});

test('does not issue a free download for a hidden product', async () => {
  await expect(
    getProductDownload({ userId: 5, productId: 42 })
  ).rejects.toMatchObject({
    code: 'PRODUCT_UNAVAILABLE'
  });
});

test('preserves an existing Pro entitlement when the product is hidden from public views', async () => {
  jest.mocked(client.productVersion.findFirst).mockResolvedValue({
    id: 9,
    imageKey: 'purchased.jpg',
    status: 'RETIRED'
  } as never);
  jest.mocked(client.productEntitlement.findUnique).mockResolvedValue({
    titleAtPurchase: '구매한 작품'
  } as never);
  await expect(
    getProductDownload({
      userId: 5,
      productId: 42,
      productVersionId: 9
    })
  ).resolves.toEqual({
    key: 'original/purchased.jpg',
    filename: '구매한 작품.jpg'
  });
});
