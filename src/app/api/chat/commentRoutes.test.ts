/** @jest-environment node */
import type { NextRequest } from 'next/server';
import client from '@libs/server/client';
import { checkActiveSession } from '@libs/server/userAccount';
import * as productCollection from './product/[productId]/route';
import * as boardCollection from './board/[boardId]/route';
import * as productComment from './product/[productId]/[commentId]/route';
import * as boardComment from './board/[boardId]/[commentId]/route';

jest.mock('@libs/server/client', () => ({
  __esModule: true,
  default: {
    $transaction: jest.fn(),
    $queryRaw: jest.fn(),
    product: { findFirst: jest.fn(), update: jest.fn() },
    board: { findFirst: jest.fn(), update: jest.fn() },
    chat: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      updateMany: jest.fn(),
      deleteMany: jest.fn(),
      count: jest.fn()
    },
    boardChat: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      updateMany: jest.fn(),
      deleteMany: jest.fn(),
      count: jest.fn()
    },
    moderationAudit: { findFirst: jest.fn() },
    moderationReport: { findFirst: jest.fn(), updateMany: jest.fn() }
  }
}));

jest.mock('@libs/server/userAccount', () => ({
  checkActiveSession: jest.fn()
}));
jest.mock('@libs/server/utils', () => ({
  dbNow: () => new Date('2026-12-07')
}));

const activeSession = {
  checkError: false,
  userId: '7',
  sessionVersion: 0
} as const;
const visible = { moderationHiddenAt: null, authorDeletedAt: null };
const createdAt = new Date('2026-12-06T12:00:00.001Z');
const request = (query = '', body?: unknown) =>
  ({
    nextUrl: new URL(`http://localhost/${query}`),
    json: async () => body
  }) as NextRequest;

test('product preview returns one comment and resumes immediately after it', async () => {
  const list = jest.mocked(client.chat.findMany);
  jest.mocked(client.product.findFirst).mockResolvedValueOnce({ id: 3 } as never);
  const row = (id: number) => ({
    id,
    productId: 3,
    description: 'body',
    createdAt,
    userId: 7,
    user: { name: 'Person', image: null, deletionStatus: 'ACTIVE' }
  });
  list.mockResolvedValueOnce([row(9), row(8)] as never);
  const params = Promise.resolve({ productId: '3' });
  const preview = await (
    await productCollection.GET(request('?comment=0&preview=1'), { params })
  ).json();
  expect(preview.comments.map(({ id }: { id: number }) => id)).toEqual([9]);
  expect(preview.nextCursor).toEqual(expect.any(String));
  expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ take: 2 }));

  jest.mocked(client.product.findFirst).mockResolvedValueOnce({ id: 3 } as never);
  list.mockResolvedValueOnce([row(8)] as never);
  const next = await (
    await productCollection.GET(request(`?cursor=${preview.nextCursor}`), { params })
  ).json();
  expect(next.comments[0].id).toBe(8);
  expect(next.nextCursor).toBeNull();
  expect(list).toHaveBeenLastCalledWith(
    expect.objectContaining({
      take: 4,
      where: expect.objectContaining({
        OR: [{ createdAt: { lt: createdAt } }, { createdAt, id: { lt: 9 } }]
      })
    })
  );
});

const cases = [
  {
    kind: 'product',
    postField: 'description',
    delegate: client.chat,
    parent: client.product,
    parentKey: 'productId',
    countKey: 'commentsCount',
    targetType: 'PRODUCT_COMMENT',
    get: (req: NextRequest) =>
      productCollection.GET(req, {
        params: Promise.resolve({ productId: '3' })
      }),
    post: (req: NextRequest) =>
      productCollection.POST(req, {
        params: Promise.resolve({ productId: '3' })
      }),
    patch: (req: NextRequest, parentId = '3', commentId = '2') =>
      productComment.PATCH(req, {
        params: Promise.resolve({ productId: parentId, commentId })
      }),
    delete: (req: NextRequest) =>
      productComment.DELETE(req, {
        params: Promise.resolve({ productId: '3', commentId: '2' })
      })
  },
  {
    kind: 'board',
    postField: 'chat',
    delegate: client.boardChat,
    parent: client.board,
    parentKey: 'boardId',
    countKey: 'commentCount',
    targetType: 'BOARD_COMMENT',
    get: (req: NextRequest) =>
      boardCollection.GET(req, { params: Promise.resolve({ boardId: '3' }) }),
    post: (req: NextRequest) =>
      boardCollection.POST(req, { params: Promise.resolve({ boardId: '3' }) }),
    patch: (req: NextRequest, parentId = '3', commentId = '2') =>
      boardComment.PATCH(req, {
        params: Promise.resolve({ boardId: parentId, commentId })
      }),
    delete: (req: NextRequest) =>
      boardComment.DELETE(req, {
        params: Promise.resolve({ boardId: '3', commentId: '2' })
      })
  }
] as const;

describe.each(cases)('$kind comment routes', (testCase) => {
  const tx = client.$transaction as jest.Mock;
  const lock = client.$queryRaw as jest.Mock;
  const parent = testCase.parent.findFirst as jest.Mock;
  const target = testCase.delegate.findFirst as jest.Mock;
  const list = testCase.delegate.findMany as jest.Mock;
  const create = testCase.delegate.create as jest.Mock;
  const update = testCase.delegate.updateMany as jest.Mock;
  const remove = testCase.delegate.deleteMany as jest.Mock;
  const count = testCase.delegate.count as jest.Mock;
  const parentWhere = {
    [testCase.parentKey]: 3
  };
  const ownerTargetWhere = { ...parentWhere, id: 2, userId: 7 };

  beforeEach(() => {
    jest.resetAllMocks();
    jest.mocked(checkActiveSession).mockResolvedValue(activeSession);
    tx.mockImplementation(async (callback) => callback(client));
    lock.mockResolvedValue([{ id: 3 }]);
    parent.mockResolvedValue({ id: 3 });
    target.mockResolvedValue({ userId: 7, moderationHiddenAt: null });
    list.mockResolvedValue([]);
    create.mockResolvedValue({ id: 1 });
    update.mockResolvedValue({ count: 1 });
    remove.mockResolvedValue({ count: 1 });
    count.mockResolvedValue(12);
    jest.mocked(client.moderationAudit.findFirst).mockResolvedValue(null);
  });

  test('rejects unauthenticated writes before opening a transaction', async () => {
    jest.mocked(checkActiveSession).mockResolvedValue({
      checkError: true,
      message: 'Inactive account'
    });
    expect(
      (await testCase.patch(request('', { description: 'edit' }))).status
    ).toBe(401);
    expect((await testCase.delete(request())).status).toBe(401);
    expect(
      (await testCase.post(request('', { [testCase.postField]: 'add' }))).status
    ).toBe(401);
    expect(tx).not.toHaveBeenCalled();
  });

  test('validates PostgreSQL integer IDs and nonblank text through the write route', async () => {
    for (const invalid of ['0', '-1', '3.2', '3e2', '2147483648']) {
      expect(
        (
          await testCase.patch(
            request('', { description: 'edit' }),
            '3',
            invalid
          )
        ).status
      ).toBe(400);
      expect(
        (await testCase.patch(request('', { description: 'edit' }), invalid))
          .status
      ).toBe(400);
    }
    for (const description of ['', ' \n\t', 'x'.repeat(2001), 100]) {
      expect((await testCase.patch(request('', { description }))).status).toBe(
        400
      );
    }
    expect(tx).not.toHaveBeenCalled();
  });

  test('rejects a different author and a comment absent from the exact parent', async () => {
    target.mockResolvedValueOnce({ userId: 8, moderationHiddenAt: null });
    expect(
      (await testCase.patch(request('', { description: 'edit' }))).status
    ).toBe(403);
    target.mockResolvedValueOnce({ userId: 8, moderationHiddenAt: null });
    expect((await testCase.delete(request())).status).toBe(403);
    target.mockResolvedValueOnce({ userId: 8, moderationHiddenAt: createdAt });
    expect((await testCase.delete(request())).status).toBe(404);
    target.mockResolvedValueOnce(null);
    expect(
      (await testCase.patch(request('', { description: 'edit' }), '4')).status
    ).toBe(404);
    expect(target).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { [testCase.parentKey]: 4, id: 2, ...visible }
      })
    );
    expect(update).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    expect(client.moderationReport.updateMany).not.toHaveBeenCalled();
  });

  test('takes the parent lock before applying an owner-scoped, visible-only edit', async () => {
    const response = await testCase.patch(
      request('', { description: ' edit ' })
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(lock.mock.calls[0][0].join(' ')).toContain('FOR NO KEY UPDATE');
    expect(lock.mock.invocationCallOrder[0]).toBeLessThan(
      target.mock.invocationCallOrder[0]
    );
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { ...ownerTargetWhere, ...visible },
        data: expect.objectContaining({ description: 'edit' })
      })
    );
  });

  test('reconciles the stored count on create and logical delete, and rejects a second delete', async () => {
    const creation = await testCase.post(
      request('', { [testCase.postField]: 'new' })
    );
    expect(creation.status).toBe(200);
    expect(await creation.json()).toEqual({
      ok: true,
      chat: { id: 1 },
      commentCount: 12
    });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          ...parentWhere,
          userId: 7,
          description: 'new'
        })
      })
    );
    const deletion = await testCase.delete(request());
    expect(await deletion.json()).toEqual({ ok: true, commentCount: 12 });
    target.mockResolvedValueOnce(null);
    expect((await testCase.delete(request())).status).toBe(404);
    expect(remove).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledWith({
      where: { ...ownerTargetWhere, authorDeletedAt: null },
      data: { authorDeletedAt: expect.any(Date), updatedAt: expect.any(Date) }
    });
    expect(count).toHaveBeenCalledWith({
      where: { ...parentWhere, ...visible }
    });
    expect(testCase.parent.update).toHaveBeenCalledWith({
      where: { id: 3 },
      data: { [testCase.countKey]: 12 }
    });
  });

  test('preserves the body and marks related reports when deleting a hidden comment', async () => {
    target.mockResolvedValueOnce({ userId: 7, moderationHiddenAt: createdAt });
    expect((await testCase.delete(request())).status).toBe(200);
    expect(update).toHaveBeenCalledWith({
      where: { ...ownerTargetWhere, authorDeletedAt: null },
      data: { authorDeletedAt: expect.any(Date), updatedAt: expect.any(Date) }
    });
    expect(client.moderationReport.updateMany).toHaveBeenCalledWith({
      where: { targetType: testCase.targetType, targetId: 2 },
      data: { targetAuthorDeleted: true }
    });
    expect(remove).not.toHaveBeenCalled();
  });

  test('filters unavailable parents and does not access their comments', async () => {
    parent.mockResolvedValue(null);
    expect((await testCase.get(request())).status).toBe(404);
    expect(
      (await testCase.patch(request('', { description: 'edit' }))).status
    ).toBe(404);
    expect(list).not.toHaveBeenCalled();
    expect(target).not.toHaveBeenCalled();
  });

  test('continues a tied timestamp with a stable cursor and permits legacy numeric cursors', async () => {
    const row = (id: number, deletionStatus = 'ACTIVE') => ({
      ...parentWhere,
      id,
      description: 'body',
      createdAt,
      updatedAt: createdAt,
      userId: 7,
      user: { deletionStatus, name: 'Person', image: 'avatar' }
    });
    list.mockResolvedValueOnce([row(9), row(8, 'FINALIZING'), row(5), row(4)]);
    const page = await (await testCase.get(request('?comment=0'))).json();
    expect(page.comments.map((comment: { id: number }) => comment.id)).toEqual([
      9, 8, 5
    ]);
    expect(page.comments[1]).toMatchObject({
      userId: null,
      user: { name: '[deleted] 사용자', image: null }
    });
    expect(page.nextCursor).toEqual(expect.any(String));
    expect(list).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          ...parentWhere,
          ...visible,
          [testCase.kind]: expect.any(Object)
        }),
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 4
      })
    );
    list.mockResolvedValueOnce([row(4)]);
    const nextPage = await (
      await testCase.get(request(`?cursor=${page.nextCursor}`))
    ).json();
    expect(nextPage.comments[0].id).toBe(4);
    expect(nextPage.nextCursor).toBeNull();
    const boundary = [
      { createdAt: { lt: createdAt } },
      { createdAt, id: { lt: 5 } }
    ];
    expect(list).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ OR: boundary })
      })
    );
    expect(target).not.toHaveBeenCalled();
    target.mockResolvedValueOnce({ createdAt });
    expect((await testCase.get(request('?comment=5'))).status).toBe(200);
    expect(target).toHaveBeenLastCalledWith({
      where: { ...parentWhere, id: 5 },
      select: { createdAt: true }
    });
    expect(list).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ OR: boundary })
      })
    );
  });
});
