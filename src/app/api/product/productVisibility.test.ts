/** @jest-environment node */
import { NextRequest } from 'next/server';
import client from '@libs/server/client';
import { createAccessToken } from '@libs/server/auth';
import { GET } from './[productId]/route';

let mockToken: string | undefined;
jest.mock('next/headers', () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: () => ({ value: mockToken }) })
}));
jest.mock('@libs/server/client', () => ({
  product: { findFirst: jest.fn() },
  user: { findUnique: jest.fn() }
}));
jest.mock('@libs/server/productDownloads', () => ({}));

const request = new NextRequest('http://localhost/api/product/5');
const context = { params: Promise.resolve({ productId: '5' }) };
const active = {
  delete: false,
  deletedAt: null,
  deletionStatus: 'ACTIVE',
  sessionVersion: 2
};

beforeEach(() => {
  jest.replaceProperty(process, 'env', {
    ...process.env,
    ACCESS_TOKEN_SECRET: 'visibility-test-only'
  });
  mockToken = undefined;
  jest.mocked(client.user.findUnique).mockResolvedValue(active as never);
});
afterEach(() => jest.restoreAllMocks());

test.each(['FAILED', 'PROCESSING'])(
  '%s requires the current active owner',
  async (status) => {
    const product = { userId: 17, status, title: '작성 중' };
    jest.mocked(client.product.findFirst).mockResolvedValue(product as never);
    for (const token of [
      undefined,
      createAccessToken('18', 0, 2),
      createAccessToken('17', 0, 1)
    ]) {
      mockToken = token;
      const response = await GET(request, context);
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ ok: false });
    }
    mockToken = createAccessToken('17', 0, 2);
    jest.mocked(client.user.findUnique).mockResolvedValueOnce({
      ...active,
      deletionStatus: 'PENDING'
    } as never);
    expect((await GET(request, context)).status).toBe(404);
    const response = await GET(request, context);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(await response.json()).toMatchObject({ ok: true, product });
  }
);

test('public products remain visible to guests', async () => {
  jest
    .mocked(client.product.findFirst)
    .mockResolvedValue({ status: 'READY' } as never);
  expect((await GET(request, context)).status).toBe(200);
  expect(client.product.findFirst).toHaveBeenCalledWith(
    expect.objectContaining({
      where: { id: 5, saleStatus: 'ACTIVE', moderationHiddenAt: null }
    })
  );
});

test('owner reads require a session before lookup and restrict the query to that account', async () => {
  const ownerRequest = new NextRequest(
    'http://localhost/api/product/5?owner=1'
  );
  jest.clearAllMocks();
  expect((await GET(ownerRequest, context)).status).toBe(401);
  expect(client.product.findFirst).not.toHaveBeenCalled();
  mockToken = createAccessToken('17', 0, 2);
  jest.mocked(client.product.findFirst).mockResolvedValueOnce(null);
  expect((await GET(ownerRequest, context)).status).toBe(404);
  expect(client.product.findFirst).toHaveBeenCalledWith(
    expect.objectContaining({
      where: expect.objectContaining({ userId: 17, id: 5 })
    })
  );
});
