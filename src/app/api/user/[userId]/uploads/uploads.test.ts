/** @jest-environment node */
import { NextRequest } from 'next/server';
import { GET, DELETE } from './route';
import { GET as products } from '../products/route';
import client from '@libs/server/client';
import { checkActiveSession } from '@libs/server/userAccount';
jest.mock('@libs/server/userAccount', () => ({
  checkActiveSession: jest.fn()
}));
jest.mock('@libs/server/client', () => ({
  product: { findMany: jest.fn(), updateMany: jest.fn() },
  board: { findMany: jest.fn() }
}));
const req = new NextRequest('http://localhost/api/user/7/uploads?productId=9');
const params = { params: Promise.resolve({ userId: '7' }) };
beforeEach(() => {
  jest.clearAllMocks();
  jest
    .mocked(checkActiveSession)
    .mockResolvedValue({ checkError: false, userId: 7 } as never);
});
test('guests and other users cannot read or remove uploads', async () => {
  const ownerList = new NextRequest(
    'http://localhost/api/user/7/products?includeFailed=1'
  );
  for (const [auth, status] of [
    [{ checkError: true }, 401],
    [{ checkError: false, userId: 8 }, 403]
  ] as const) {
    jest.mocked(checkActiveSession).mockResolvedValue(auth as never);
    expect((await GET(req, params)).status).toBe(status);
    expect((await DELETE(req, params)).status).toBe(status);
    expect((await products(ownerList, params)).status).toBe(status);
  }
  expect(client.product.findMany).not.toHaveBeenCalled();
  expect(client.product.updateMany).not.toHaveBeenCalled();
});
test('a board with mixed results appears once with attachment counts', async () => {
  jest.mocked(client.product.findMany).mockResolvedValue([]);
  jest.mocked(client.board.findMany).mockResolvedValue([
    {
      id: 3,
      title: '글',
      images: [
        { status: 'FAILED' },
        { status: 'READY' },
        { status: 'PROCESSING' }
      ]
    }
  ] as never);
  const result = await GET(req, params);
  expect(result.headers.get('cache-control')).toContain('no-store');
  expect(await result.json()).toEqual([
    { id: 3, title: '글', type: 'board', total: 3, failed: 1, processing: 1 }
  ]);
  expect(client.board.findMany).toHaveBeenCalledWith(
    expect.objectContaining({
      where: expect.objectContaining({
        userId: 7,
        deletionStatus: 'ACTIVE',
        moderationHiddenAt: null
      })
    })
  );
});
test('cannot remove a product that finished processing after loading the list', async () => {
  jest.mocked(client.product.updateMany).mockResolvedValue({ count: 0 });
  expect((await DELETE(req, params)).status).toBe(409);
  expect(client.product.updateMany).toHaveBeenCalledWith({
    where: expect.objectContaining({
      userId: 7,
      id: 9,
      status: 'FAILED',
      saleStatus: 'ACTIVE'
    }),
    data: { saleStatus: 'WITHDRAWN' }
  });
});
