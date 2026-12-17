/** @jest-environment node */

import { NextRequest } from 'next/server';
import { revalidateTag } from 'next/cache';
import { Prisma, type ModerationReport } from '@prisma/client';
import client from '@libs/server/client';
import { refreshCommentCount } from '@libs/server/commentVisibility';
import { checkActiveSession } from '@libs/server/userAccount';
import { GET, POST } from './route';
import { PATCH } from './[reportId]/route';
import { POST as readEvidence } from './[reportId]/evidence/route';

jest.mock('@libs/server/client', () => ({
  __esModule: true,
  default: {
    $transaction: jest.fn(),
    $queryRaw: jest.fn(),
    chat: { findMany: jest.fn() },
    moderationAdmin: { findUnique: jest.fn() },
    moderationReport: { findMany: jest.fn() }
  }
}));
jest.mock('@libs/server/userAccount', () => ({
  checkActiveSession: jest.fn()
}));
jest.mock('@libs/server/commentVisibility', () => ({
  lockCommentParent: jest.fn().mockResolvedValue(true),
  isPublicCommentParent: jest.fn().mockResolvedValue(true),
  refreshCommentCount: jest.fn().mockResolvedValue(1)
}));
jest.mock('next/cache', () => ({ revalidateTag: jest.fn() }));

const now = new Date('2026-12-07T03:00:00.000Z');
const reportsUrl = 'http://localhost/api/moderation/reports';
const tx = {
  $queryRaw: jest.fn(),
  user: { findUnique: jest.fn() },
  moderationAudit: {
    create: jest.fn(),
    findMany: jest.fn(),
    updateMany: jest.fn()
  },
  chat: {
    findUnique: jest.fn(),
    findMany: jest.fn(),
    update: jest.fn(),
    delete: jest.fn()
  },
  moderationReport: {
    create: jest.fn(),
    count: jest.fn(),
    findMany: jest.fn(),
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn()
  }
};

function report(overrides: Partial<ModerationReport> = {}): ModerationReport {
  return {
    id: 50,
    reporterId: 21,
    targetType: 'PRODUCT_COMMENT',
    targetId: 10,
    targetParentId: 4,
    targetVersion: 0,
    targetAuthorId: 2,
    category: 'HARASSMENT',
    countEligible: true,
    appealReason: null,
    appealedAt: null,
    appealResolvedAt: null,
    targetAuthorDeleted: false,
    reason: 'Test reason',
    status: 'PENDING',
    createdAt: now,
    resolvedAt: null,
    resolvedById: null,
    outcome: null,
    snapshotText: 'Reported original',
    snapshotTitle: null,
    hiddenAt: null,
    ...overrides
  };
}

function makeRequest(method: string, body: unknown) {
  return new NextRequest(reportsUrl, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...(method === 'PATCH'
        ? { reason: 'Reviewed' }
        : { category: 'HARASSMENT', targetVersion: 0 }),
      ...(body as object)
    })
  });
}

describe('moderation report endpoints', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest
      .mocked(client.moderationAdmin.findUnique)
      .mockImplementation(async ({ where }) =>
        where.userId === 99 ? { id: 1, userId: 99, createdAt: now } : null
      );
    jest.mocked(checkActiveSession).mockResolvedValue({
      checkError: false,
      sessionVersion: 0,
      userId: '99'
    });
    jest.mocked(client.$transaction).mockImplementation(async (transaction) => {
      return (transaction as unknown as (db: typeof tx) => Promise<unknown>)(
        tx
      );
    });
    tx.user.findUnique.mockResolvedValue({ createdAt: new Date(0) });
    tx.moderationReport.count.mockResolvedValue(0);
    tx.moderationReport.findMany.mockResolvedValue([report()]);
    tx.moderationAudit.findMany.mockResolvedValue([]);
    jest
      .mocked(client.$queryRaw)
      .mockResolvedValue([{ id: 50, count: 1, urgent: false }]);
    tx.chat.findUnique.mockResolvedValue({ productId: 4 });
    tx.chat.findMany.mockResolvedValue([
      {
        id: 10,
        moderationVersion: 0,
        autoHiddenAt: null,
        description: 'Reported original',
        authorDeletedAt: null,
        moderationHiddenAt: null
      }
    ]);
    tx.$queryRaw.mockResolvedValue([{ id: 50 }]);
    tx.moderationReport.findUnique.mockImplementation(async ({ where }) =>
      where.id ? report() : null
    );
    tx.moderationReport.create.mockResolvedValue({ id: 50 });
    tx.moderationReport.findFirst.mockResolvedValue(null);
    tx.moderationReport.update.mockImplementation(async ({ data }) =>
      report(data)
    );
  });

  it('denies report access to an active user without DB permission', async () => {
    jest.mocked(checkActiveSession).mockResolvedValue({
      checkError: false,
      sessionVersion: 0,
      userId: '21'
    });

    const res = await GET(new NextRequest(reportsUrl));

    expect(res.status).toBe(403);
    expect(res.headers.get('cache-control')).toContain('no-store');
    expect(await res.json()).toEqual({ error: 'FORBIDDEN' });
  });

  it('submits the current snapshot without returning the original text', async () => {
    jest.mocked(checkActiveSession).mockResolvedValue({
      checkError: false,
      sessionVersion: 0,
      userId: '21'
    });

    const res = await POST(
      makeRequest('POST', {
        targetType: 'PRODUCT_COMMENT',
        targetId: 10,
        reason: '  Test reason  '
      })
    );

    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ reportId: 50 });
    expect(tx.moderationReport.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          reporterId: 21,
          targetParentId: 4,
          reason: 'Test reason',
          snapshotText: 'Reported original'
        })
      })
    );
  });

  it('returns a conflict for a repeated report', async () => {
    tx.moderationReport.create.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError('Duplicate report', {
        code: 'P2002',
        clientVersion: '5.20.0'
      })
    );

    const res = await POST(
      makeRequest('POST', { targetType: 'PRODUCT_COMMENT', targetId: 10 })
    );

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'ALREADY_REPORTED' });
  });

  it('rejects a duplicate for the current version before inserting or counting it', async () => {
    tx.moderationReport.findUnique.mockResolvedValueOnce({ id: 50 });
    const res = await POST(
      makeRequest('POST', { targetType: 'PRODUCT_COMMENT', targetId: 10 })
    );
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'ALREADY_REPORTED' });
    expect(tx.moderationReport.findUnique).toHaveBeenCalledWith({
      where: {
        reporterId_targetType_targetId_targetVersion: {
          reporterId: 99,
          targetType: 'PRODUCT_COMMENT',
          targetId: 10,
          targetVersion: 0
        }
      },
      select: { id: true }
    });
    expect(tx.moderationReport.create).not.toHaveBeenCalled();
    expect(tx.moderationReport.count).not.toHaveBeenCalled();
  });

  it('rejects a report for a version the author has since edited', async () => {
    tx.chat.findMany.mockResolvedValue([{ id: 10, moderationVersion: 1 }]);
    const res = await POST(
      makeRequest('POST', { targetType: 'PRODUCT_COMMENT', targetId: 10 })
    );
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'COMMENT_CHANGED' });
    expect(tx.moderationReport.create).not.toHaveBeenCalled();
  });

  it('does not accept a report submitted as a plain-text form', async () => {
    const res = await POST(
      new NextRequest(reportsUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body: '{"targetType":"PRODUCT_COMMENT","targetId":10}'
      })
    );

    expect(res.status).toBe(400);
    expect(tx.moderationReport.create).not.toHaveBeenCalled();
  });

  it('retains the deleted comment and the snapshot after review', async () => {
    tx.chat.findMany.mockResolvedValue([
      {
        id: 10,
        moderationVersion: 0,
        authorDeletedAt: now,
        moderationHiddenAt: null
      }
    ]);

    const res = await PATCH(makeRequest('PATCH', { action: 'DISMISS' }), {
      params: Promise.resolve({ reportId: '50' })
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      report: {
        status: 'RESOLVED',
        outcome: 'DISMISS',
        snapshotText: null,
        snapshotTitle: null,
        target: { exists: true, authorDeleted: true, parentId: 4 }
      }
    });
    expect(tx.chat.delete).not.toHaveBeenCalled();
    expect(tx.moderationReport.update.mock.calls[0][0].data).not.toHaveProperty(
      'snapshotText'
    );
  });

  it.each([
    ['normal comment', 2, false],
    ['normal comment', 3, true],
    ['너 따위는 죽어 버려', 1, true]
  ])(
    'applies the correct automatic threshold for %s with %s reports',
    async (description, count, hidden) => {
      tx.chat.findMany.mockResolvedValue([
        { id: 10, description, moderationVersion: 0 }
      ]);
      tx.moderationReport.count
        .mockResolvedValueOnce(0)
        .mockResolvedValueOnce(count);
      const res = await POST(
        makeRequest('POST', { targetType: 'PRODUCT_COMMENT', targetId: 10 })
      );
      expect(res.status).toBe(201);
      expect(tx.chat.update).toHaveBeenCalledTimes(hidden ? 1 : 0);
      if (description === 'normal comment')
        expect(tx.moderationReport.count).toHaveBeenLastCalledWith({
          where: expect.objectContaining({
            targetVersion: 0,
            countEligible: true,
            createdAt: { gte: expect.any(Date) }
          })
        });
    }
  );

  it('serves retained evidence only to administrators and logs access', async () => {
    tx.moderationReport.findUnique.mockResolvedValue(
      report({ status: 'RESOLVED' })
    );
    const params = Promise.resolve({ reportId: '50' });
    const denied = makeRequest('POST', { reason: 'Evidence review' });
    jest.mocked(checkActiveSession).mockResolvedValueOnce({
      checkError: false,
      sessionVersion: 0,
      userId: '21'
    });
    expect((await readEvidence(denied, { params })).status).toBe(403);
    expect(tx.moderationAudit.create).not.toHaveBeenCalled();
    const response = await readEvidence(
      makeRequest('POST', { reason: 'Evidence review' }),
      { params }
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      snapshot: 'Reported original'
    });
    expect(tx.moderationAudit.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'EVIDENCE_VIEW', adminId: 99 })
    });
  });

  it.each(['PRODUCT', 'BOARD'] as const)(
    'requires an audited request for %s evidence',
    async (targetType) => {
      const item = report({ targetType, snapshotTitle: 'Private title' });
      tx.moderationReport.findUnique.mockResolvedValue(item);
      const response = await readEvidence(
        makeRequest('POST', { reason: 'Evidence review' }),
        { params: Promise.resolve({ reportId: '50' }) }
      );
      expect(await response.json()).toMatchObject({
        title: 'Private title',
        snapshot: 'Reported original'
      });
      expect(tx.moderationReport.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 50 } })
      );
      expect(tx.moderationAudit.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          action: 'EVIDENCE_VIEW',
          adminId: 99,
          reportId: 50
        })
      });
    }
  );
  it.each(['priority=invalid', 'target=invalid'])(
    'rejects invalid filter %s',
    async (query) => {
      expect(
        (await GET(new NextRequest(reportsUrl + '?' + query))).status
      ).toBe(400);
      expect(client.$queryRaw).not.toHaveBeenCalled();
    }
  );
  it('denies restore of an author-deleted comment', async () => {
    tx.moderationReport.findUnique.mockResolvedValue(
      report({ status: 'RESOLVED', outcome: 'HIDE', hiddenAt: now })
    );
    tx.chat.findMany.mockResolvedValue([
      {
        id: 10,
        moderationVersion: 0,
        authorDeletedAt: now,
        moderationHiddenAt: now
      }
    ]);

    const res = await PATCH(makeRequest('PATCH', { action: 'RESTORE' }), {
      params: Promise.resolve({ reportId: '50' })
    });

    expect(res.status).toBe(409);
    expect(tx.chat.update).not.toHaveBeenCalled();
  });

  it('resolves pending reports for the same deleted comment version', async () => {
    tx.chat.findMany.mockResolvedValue([
      {
        id: 10,
        moderationVersion: 0,
        authorDeletedAt: now,
        moderationHiddenAt: null
      }
    ]);

    const res = await PATCH(makeRequest('PATCH', { action: 'DISMISS' }), {
      params: Promise.resolve({ reportId: '50' })
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      report: {
        snapshotText: null,
        target: { exists: true, authorDeleted: true }
      }
    });
    expect(tx.moderationReport.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ targetVersion: 0, status: 'PENDING' })
      })
    );
  });

  it('returns only the valid cursor page and protects pending snapshots', async () => {
    jest
      .mocked(client.moderationReport.findMany)
      .mockResolvedValue(
        Array.from({ length: 21 }, (_, index) => report({ id: 50 - index }))
      );
    jest.mocked(client.chat.findMany).mockResolvedValue([]);

    jest.mocked(client.$queryRaw).mockResolvedValue(
      Array.from({ length: 21 }, (_, index) => ({
        id: 50 - index,
        count: 1,
        urgent: false
      }))
    );
    const res = await GET(
      new NextRequest(`${reportsUrl}?status=PENDING&beforeId=51`)
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    const { reports, nextCursor } = await res.json();
    expect(reports).toHaveLength(20);
    expect(nextCursor).toBe(31);
    expect(reports[0]).toMatchObject({
      id: 50,
      snapshotText: null,
      target: { exists: false, parentId: 4 }
    });
    expect(client.moderationReport.findMany).toHaveBeenCalledWith({
      select: expect.not.objectContaining({ snapshotText: true }),
      where: {
        id: { in: Array.from({ length: 20 }, (_, index) => 50 - index) }
      },
      orderBy: { id: 'desc' }
    });
  });

  it('reconciles public counts when a hidden comment is restored', async () => {
    tx.moderationReport.findUnique.mockResolvedValue(
      report({ status: 'RESOLVED', outcome: 'HIDE', hiddenAt: now })
    );
    tx.chat.findMany.mockResolvedValue([
      {
        id: 10,
        moderationVersion: 0,
        authorDeletedAt: null,
        moderationHiddenAt: now
      }
    ]);

    const res = await PATCH(makeRequest('PATCH', { action: 'RESTORE' }), {
      params: Promise.resolve({ reportId: '50' })
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      report: { outcome: 'RESTORE', target: { hidden: false } }
    });
    expect(tx.chat.update).toHaveBeenCalledWith({
      where: { id: 10 },
      data: { moderationHiddenAt: null, autoHiddenAt: null }
    });
    expect(refreshCommentCount).toHaveBeenCalledWith(tx, 'product', 4);
    expect(revalidateTag).toHaveBeenCalledWith('userProducts', { expire: 0 });
  });

  it('hides a reported comment and retries without changing its hidden state again', async () => {
    const res = await PATCH(makeRequest('PATCH', { action: 'HIDE' }), {
      params: Promise.resolve({ reportId: '50' })
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      report: {
        outcome: 'HIDE',
        snapshotText: null,
        target: { hidden: true, canRestore: true }
      }
    });
    expect(refreshCommentCount).toHaveBeenCalledWith(tx, 'product', 4);
    expect(tx.chat.update).toHaveBeenCalledTimes(1);

    tx.moderationReport.findUnique.mockResolvedValue(
      report({ status: 'RESOLVED', outcome: 'HIDE', hiddenAt: now })
    );
    tx.chat.findMany.mockResolvedValue([
      {
        id: 10,
        moderationVersion: 0,
        authorDeletedAt: null,
        moderationHiddenAt: now
      }
    ]);

    const retry = await PATCH(makeRequest('PATCH', { action: 'HIDE' }), {
      params: Promise.resolve({ reportId: '50' })
    });

    expect(retry.status).toBe(200);
    expect(tx.chat.update).toHaveBeenCalledTimes(1);
  });

  it('rejects a stale restore after the comment has been hidden again', async () => {
    const staleReport = report({
      status: 'RESOLVED',
      outcome: 'HIDE',
      hiddenAt: now
    });
    tx.moderationReport.findUnique.mockResolvedValue(staleReport);
    tx.chat.findMany.mockResolvedValue([
      {
        id: 10,
        moderationVersion: 0,
        autoHiddenAt: null,
        authorDeletedAt: null,
        moderationHiddenAt: new Date('2026-12-07T04:00:00.000Z')
      }
    ]);

    const res = await PATCH(makeRequest('PATCH', { action: 'RESTORE' }), {
      params: Promise.resolve({ reportId: '50' })
    });

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'TARGET_NOT_RESTORABLE' });
    expect(tx.chat.update).not.toHaveBeenCalled();
  });

  it('does not assign an existing hide decision to another pending report', async () => {
    tx.chat.findMany.mockResolvedValue([
      {
        id: 10,
        moderationVersion: 0,
        authorDeletedAt: null,
        moderationHiddenAt: now
      }
    ]);
    const res = await PATCH(makeRequest('PATCH', { action: 'HIDE' }), {
      params: Promise.resolve({ reportId: '50' })
    });

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'TARGET_ALREADY_HIDDEN' });
    expect(tx.moderationReport.update).not.toHaveBeenCalled();
  });

  it('omits closed originals and disables stale restore controls in the list', async () => {
    jest
      .mocked(client.moderationReport.findMany)
      .mockResolvedValue([
        report({ status: 'RESOLVED', outcome: 'HIDE', hiddenAt: now })
      ]);
    jest.mocked(client.chat.findMany).mockResolvedValue([
      {
        id: 10,
        moderationVersion: 0,
        autoHiddenAt: null,
        productId: 4,
        userId: 2,
        description: '',
        createdAt: now,
        updatedAt: now,
        authorDeletedAt: null,
        moderationHiddenAt: new Date('2026-12-07T04:00:00.000Z')
      }
    ]);

    const res = await GET(new NextRequest(`${reportsUrl}?status=RESOLVED`));

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      reports: [
        {
          snapshotText: null,
          target: { hidden: true, canRestore: false }
        }
      ]
    });
  });
});
