import client from '@libs/server/client';
import { dispatchStorageCleanupJob } from '@libs/server/storageCleanup';
import { NextRequest, NextResponse } from 'next/server';

const BATCH_SIZE = 100;
const RETRY_AFTER_MS = 5 * 60 * 1000;

export async function POST(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret)
    return NextResponse.json(
      { ok: false, message: 'CRON_SECRET is not configured' },
      { status: 503 }
    );
  if (request.headers.get('authorization') !== `Bearer ${secret}`)
    return NextResponse.json({ ok: false }, { status: 401 });

  const olderThan = new Date(Date.now() - RETRY_AFTER_MS);
  const jobs = await client.storageCleanupJob.findMany({
    where: {
      payload: { path: ['profileKeys'], array_contains: [] },
      OR: [
        { status: { in: ['PENDING', 'FAILED'] } },
        { status: 'QUEUED', updatedAt: { lt: olderThan } }
      ]
    },
    select: { id: true },
    orderBy: { updatedAt: 'asc' },
    take: BATCH_SIZE
  });

  const results = await Promise.all(
    jobs.map((job) =>
      dispatchStorageCleanupJob(job.id, { retryQueued: true })
    )
  );
  const dispatched = results.filter(Boolean).length;
  return NextResponse.json({
    ok: true,
    found: jobs.length,
    dispatched,
    failed: results.length - dispatched
  });
}
