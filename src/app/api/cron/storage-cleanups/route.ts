import client from '@libs/server/client';
import { dispatchStorageCleanupJob } from '@libs/server/storageCleanup';
import { NextRequest, NextResponse } from 'next/server';

const BATCH_SIZE = 100;

export async function POST(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret)
    return NextResponse.json(
      { ok: false, message: 'CRON_SECRET is not configured' },
      { status: 503 }
    );
  if (request.headers.get('authorization') !== `Bearer ${secret}`)
    return NextResponse.json({ ok: false }, { status: 401 });

  const jobs = await client.storageCleanupJob.findMany({
    where: { status: 'PENDING' },
    select: { id: true },
    orderBy: { updatedAt: 'asc' },
    take: BATCH_SIZE
  });

  const results = await Promise.all(
    jobs.map((job) => dispatchStorageCleanupJob(job.id))
  );
  const dispatched = results.filter(Boolean).length;
  return NextResponse.json({
    ok: true,
    found: jobs.length,
    dispatched,
    failed: results.length - dispatched
  });
}
