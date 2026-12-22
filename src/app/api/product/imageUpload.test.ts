/** @jest-environment node */
import { NextRequest } from 'next/server';
import client from '@libs/server/client';
import { PUT as editProduct } from './[productId]/setting/route';
import { PUT as editBoard } from '../board/[boardId]/route';
import { POST as init } from './init/route';
import { POST as product } from './route';
import { POST as board } from '../board/route';
import { POST as cron } from '../cron/storage-cleanups/route';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { SQSClient } from '@aws-sdk/client-sqs';

jest.mock('@libs/server/auth', () => ({
  checkAuth: async () => ({ userId: 7 })
}));
jest.mock('@libs/server/userAccount', () => ({
  isActiveSessionAccount: () => true,
  checkActiveSession: async () => ({ userId: 7 })
}));

jest.mock('@aws-sdk/s3-presigned-post', () => ({
  createPresignedPost: jest.fn()
}));
jest.mock('uuid', () => ({ v4: () => 'abc' }));
jest.mock('@libs/server/client', () => ({
  $transaction: jest.fn(),
  imageUploadTicket: {
    createMany: jest.fn(),
    findMany: jest.fn(),
    updateMany: jest.fn(),
    deleteMany: jest.fn()
  },
  storageCleanupJob: {
    findMany: jest.fn(),
    findUnique: jest.fn(),
    updateMany: jest.fn()
  },
  product: { findFirst: jest.fn(), findUnique: jest.fn() },
  board: { findUnique: jest.fn() },
  boardImage: { findFirst: jest.fn() }
}));
const key = 'temp/abc.jpg';
const request = (body: unknown) =>
  new NextRequest('http://localhost/api', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { authorization: 'Bearer test' }
  });
const post = {
  title: 'test',
  description: 'body',
  hashtag: 'tag',
  productAuth: false,
  ratio: '1',
  tempKey: key
};
const tx = {
  product: { create: jest.fn(), updateMany: jest.fn(), update: jest.fn() },
  productVersion: { updateMany: jest.fn() },
  board: { create: jest.fn(), updateMany: jest.fn() },
  boardTag: { create: jest.fn(), upsert: jest.fn() },
  boardHit: { create: jest.fn() },
  boardImage: { create: jest.fn(), updateMany: jest.fn() },
  productHit: { create: jest.fn() },
  hashTag: { create: jest.fn(), upsert: jest.fn(), deleteMany: jest.fn() },
  imageUploadTicket: client.imageUploadTicket,
  storageCleanupJob: { create: jest.fn() }
};
const send = jest.spyOn(SQSClient.prototype, 'send');
const original = { ...process.env };
beforeEach(() => {
  jest.clearAllMocks();
  process.env.CRON_SECRET = 'test';
  process.env.AWS_SQS_QUEUE_URL = 'queue';
  jest
    .mocked(client.$transaction)
    .mockImplementation(async (callback) =>
      (callback as unknown as (arg: typeof tx) => Promise<unknown>)(tx)
    );
  jest.mocked(tx.imageUploadTicket.deleteMany).mockResolvedValue({ count: 1 });
  tx.product.create.mockResolvedValue({ id: 12 });
  tx.board.create.mockResolvedValue({ id: 12 });
  tx.boardImage.create.mockResolvedValue({ id: 23 });
  jest.mocked(client.storageCleanupJob.findMany).mockResolvedValue([]);
  jest.mocked(client.product.findFirst).mockResolvedValue({ id: 12 } as never);
  jest
    .mocked(client.boardImage.findFirst)
    .mockResolvedValue({ id: 23 } as never);
  tx.product.updateMany.mockResolvedValue({ count: 1 });
  tx.boardImage.updateMany.mockResolvedValue({ count: 1 });
  send.mockImplementation(async () => ({}));
  jest
    .mocked(createPresignedPost)
    .mockResolvedValue({ url: 'url', fields: {} });
});
afterAll(() => {
  send.mockRestore();
  process.env = original;
});
test('rejects unsupported extensions and over-limit requests before signing', async () => {
  for (const fileInfos of [
    [{ name: 'a.svg', ext: 'svg' }],
    [{ name: 'a.gif', ext: 'gif' }],
    Array(4).fill({ name: 'a.jpg', ext: 'jpg' })
  ]) {
    expect((await init(request({ fileInfos }))).status).toBe(400);
  }
  expect(createPresignedPost).not.toHaveBeenCalled();
});
test('signs a specific MIME type and persists ownership', async () => {
  expect(
    (await init(request({ fileInfos: [{ name: 'abc.jpg', ext: 'jpg' }] })))
      .status
  ).toBe(200);
  expect(createPresignedPost).toHaveBeenCalledWith(
    expect.anything(),
    expect.objectContaining({ Fields: { 'Content-Type': 'image/jpeg' } })
  );
  expect(tx.imageUploadTicket.createMany).toHaveBeenCalledWith({
    data: [expect.objectContaining({ userId: 7, tempKey: key })]
  });
});
test('unowned, expired or consumed tickets abort the transaction', async () => {
  jest
    .mocked(tx.imageUploadTicket.deleteMany)
    .mockResolvedValueOnce({ count: 0 });
  expect((await product(request(post))).status).toBe(409);
  expect(tx.imageUploadTicket.deleteMany).toHaveBeenCalledWith(
    expect.objectContaining({
      where: expect.objectContaining({
        tempKey: key,
        userId: 7,
        expiresAt: { gt: expect.any(Date) }
      })
    })
  );
  expect(send).not.toHaveBeenCalled();
});
test('a send failure keeps the draft under the original ID and marks only that image failed', async () => {
  send.mockRejectedValueOnce(new Error('offline') as never);
  expect(await (await product(request(post))).json()).toMatchObject({
    ok: true,
    id: 12,
    imageFailed: true
  });
  expect(tx.productHit.create).toHaveBeenCalled();
  expect(tx.hashTag.create).toHaveBeenCalled();
  expect(tx.product.updateMany).toHaveBeenCalledWith({
    where: expect.objectContaining({
      id: 12,
      image: 'abc.jpg',
      status: 'PROCESSING'
    }),
    data: { status: 'FAILED' }
  });
  expect(send).toHaveBeenCalledTimes(1);
});
test('rejects duplicate board keys and more than three images', async () => {
  for (const urls of [
    Array(2).fill({ url: 'abc.jpg' }),
    Array(4).fill({ url: 'abc.jpg' })
  ]) {
    expect((await board(request({ ...post, hashtags: '', urls }))).status).toBe(
      400
    );
  }
  expect(tx.board.create).not.toHaveBeenCalled();
});
test('no image board needs no queue message', async () => {
  expect(
    (await board(request({ ...post, urls: [], hashtags: '' }))).status
  ).toBe(200);
  expect(send).not.toHaveBeenCalled();
});
test('cleanup cron leaves all upload tickets alone', async () => {
  await cron(request({}));
  expect(tx.imageUploadTicket.findMany).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
});
test('the modal still reports processing for an old upload', () => {
  const { timeFailed } =
    jest.requireActual<typeof import('@libs/server/utils')>(
      '@libs/server/utils'
    );
  expect(
    timeFailed({ status: 'PROCESSING', createdAt: new Date(0) } as never)
  ).toBe('P');
});
test('cron ignores already queued and DLQ-failed cleanup jobs', async () => {
  await cron(request({}));
  expect(client.storageCleanupJob.findMany).toHaveBeenCalledWith(
    expect.objectContaining({ where: { status: 'PENDING' } })
  );
});
test('non-owners cannot edit products or boards or consume upload tickets', async () => {
  jest.mocked(client.product.findUnique).mockResolvedValueOnce({
    id: 12, userId: 8, saleStatus: 'ACTIVE'
  } as never);
  jest.mocked(client.board.findUnique).mockResolvedValueOnce({
    id: 12, userId: 8, deletionStatus: 'ACTIVE'
  } as never);
  const productResponse = await editProduct(request(post), {
    params: Promise.resolve({ productId: '12' })
  });
  const boardResponse = await editBoard(
    request({ ...post, boardtag: 'tag', imageKeys: [key] }),
    { params: Promise.resolve({ boardId: '12' }) }
  );
  expect(productResponse.status).toBe(403);
  expect(boardResponse.status).toBe(403);
  expect(client.$transaction).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
});

test('replacement edits require a claim even with an active session', async () => {
  jest.mocked(client.product.findUnique).mockResolvedValueOnce({
    id: 12,
    userId: 7,
    saleStatus: 'ACTIVE',
    status: 'READY',
    auth: false,
    image: 'old.jpg'
  } as never);
  jest
    .mocked(tx.imageUploadTicket.deleteMany)
    .mockResolvedValueOnce({ count: 0 });
  expect(
    (
      await editProduct(request(post), {
        params: Promise.resolve({ productId: '12' })
      })
    ).status
  ).toBe(409);
  expect(send).not.toHaveBeenCalled();
});
test('board edit sends the new image ID and retains the post ID', async () => {
  jest.mocked(client.board.findUnique).mockResolvedValueOnce({
    id: 12,
    userId: 7,
    deletionStatus: 'ACTIVE',
    updatedAt: new Date(),
    images: []
  } as never);
  tx.board.updateMany.mockResolvedValueOnce({ count: 1 });
  const response = await editBoard(
    request({ ...post, boardtag: 'tag', imageKeys: [key] }),
    { params: Promise.resolve({ boardId: '12' }) }
  );
  expect(response.status).toBe(200);
  expect(
    JSON.parse(
      (send.mock.calls[0][0] as { input: { MessageBody: string } }).input
        .MessageBody
    )
  ).toEqual({
    feenId: 12,
    tableType: 'BOARD',
    tempKeys: [{ boardImageId: { id: 23 }, tempUrl: key }]
  });
});
test('failed board delivery affects only newly attached images', async () => {
  send.mockRejectedValueOnce(new Error('offline') as never);
  const result = await board(
    request({ ...post, hashtags: 'tag', urls: [{ url: 'abc.jpg' }] })
  );
  expect(await result.json()).toMatchObject({ id: 12, imageFailed: true });
  expect(tx.boardImage.updateMany).toHaveBeenCalledWith({
    where: expect.objectContaining({
      boardId: 12,
      id: 23,
      image: 'abc.jpg',
      status: 'PROCESSING'
    }),
    data: { status: 'FAILED' }
  });
});
test('failed replacement restores the old product, tags and active version', async () => {
  jest.mocked(client.product.findUnique).mockResolvedValueOnce({
    id: 12,
    userId: 7,
    saleStatus: 'ACTIVE',
    status: 'READY',
    auth: true,
    image: 'old.jpg',
    ratio: '2',
    title: 'old',
    description: 'previous',
    hashtag: { hashtag: 'oldtag' },
    versions: [{ id: 6 }]
  } as never);
  send.mockRejectedValueOnce(new Error('offline') as never);
  const result = await editProduct(request(post), {
    params: Promise.resolve({ productId: '12' })
  });
  expect(result.status).toBe(503);
  expect(tx.product.updateMany).toHaveBeenCalledWith({
    where: expect.objectContaining({
      id: 12,
      image: 'abc.jpg',
      status: 'PROCESSING'
    }),
    data: expect.objectContaining({
      title: 'old',
      image: 'old.jpg',
      status: 'READY',
      auth: true
    })
  });
  expect(tx.hashTag.upsert).toHaveBeenLastCalledWith(
    expect.objectContaining({ update: { hashtag: 'oldtag' } })
  );
  expect(tx.productVersion.updateMany).toHaveBeenCalledWith({
    where: expect.objectContaining({ id: 6, status: 'RETIRED' }),
    data: { status: 'ACTIVE' }
  });
});
test('a late failure cannot overwrite a completed product or its version', async () => {
  tx.product.updateMany.mockResolvedValueOnce({ count: 0 });
  send.mockRejectedValueOnce(new Error('offline') as never);
  await product(request(post));
  expect(tx.productVersion.updateMany).not.toHaveBeenCalled();
});
test('cleanup publish errors stay pending for delivery', async () => {
  jest
    .mocked(client.storageCleanupJob.findMany)
    .mockResolvedValueOnce([{ id: 'cleanup' }] as never);
  jest.mocked(client.storageCleanupJob.findUnique).mockResolvedValueOnce({
    id: 'cleanup',
    status: 'PENDING',
    payload: { baseKeys: [], temporaryKeys: [key] }
  } as never);
  send.mockRejectedValueOnce(new Error('offline') as never);

  expect((await (await cron(request({}))).json()).failed).toBe(1);
  expect(client.storageCleanupJob.updateMany).toHaveBeenCalledWith(
    expect.objectContaining({
      data: expect.objectContaining({ status: 'PENDING' })
    })
  );
});
test.each(['FAILED', 'PROCESSING'])(
  'manual %s replacement uses a fresh ticket and the original ID',
  async (status) => {
    jest
      .mocked(client.product.findUnique)
      .mockResolvedValueOnce({
        id: 12,
        userId: 7,
        saleStatus: 'ACTIVE',
        status,
        auth: false,
        image: 'old.jpg'
      } as never);
    tx.product.update.mockResolvedValueOnce({ id: 12, status: 'PROCESSING' });
    const result = await editProduct(
      request({
        ...post,
        ...(status === 'PROCESSING' ? { replacingKey: 'old.jpg' } : {})
      }),
      { params: Promise.resolve({ productId: '12' }) }
    );
    expect(result.status).toBe(200);
    expect(tx.product.create).not.toHaveBeenCalled();
    expect(tx.product.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: 12, status, image: 'old.jpg' }),
        data: expect.objectContaining({
          image: 'abc.jpg',
          status: 'PROCESSING'
        })
      })
    );
    expect(tx.imageUploadTicket.deleteMany).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledTimes(1);
  }
);
test('a stale replacement cannot overwrite a different in-flight upload', async () => {
  jest
    .mocked(client.product.findUnique)
    .mockResolvedValueOnce({
      id: 12,
      userId: 7,
      saleStatus: 'ACTIVE',
      status: 'PROCESSING',
      auth: false,
      image: 'newer.jpg'
    } as never);
  const result = await editProduct(
    request({ ...post, replacingKey: 'old.jpg' }),
    { params: Promise.resolve({ productId: '12' }) }
  );
  expect(result.status).toBe(409);
  expect(tx.product.update).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
});
