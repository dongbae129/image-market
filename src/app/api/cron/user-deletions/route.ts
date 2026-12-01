import { finalizeUserDeletion } from '@libs/server/userDeletionFinalization';
import client from '@libs/server/client';
import { NextRequest, NextResponse } from 'next/server';

const LIMIT = 50;

const unlinkKakao = async (providerUserId: string) => {
  const adminKey = process.env.KAKAO_ADMIN_KEY;
  if (!adminKey) throw new Error('KAKAO_ADMIN_KEY is not configured');
  const response = await fetch('https://kapi.kakao.com/v1/user/unlink', {
    method: 'POST',
    headers: {
      Authorization: `KakaoAK ${adminKey}`,
      'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8'
    },
    body: new URLSearchParams({
      target_id_type: 'user_id',
      target_id: providerUserId
    })
  });
  if (!response.ok) throw new Error(`Kakao unlink failed (${response.status})`);
};

export async function POST(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret)
    return NextResponse.json(
      { ok: false, message: 'CRON_SECRET is not configured' },
      { status: 503 }
    );
  if (request.headers.get('authorization') !== `Bearer ${secret}`)
    return NextResponse.json({ ok: false }, { status: 401 });

  const now = new Date();
  await client.emailChangeRequest.deleteMany({
    where: { expiresAt: { lte: now } }
  });

  const unlinkRetries = await client.userDeletionJob.findMany({
    where: { provider: 'kakao', status: 'UNLINK_PENDING' },
    take: LIMIT,
    orderBy: { updatedAt: 'asc' }
  });
  for (const job of unlinkRetries) {
    try {
      if (!job.providerUserId)
        throw new Error('Kakao provider user id is missing');
      await unlinkKakao(job.providerUserId);
      await client.userDeletionJob.update({
        where: { id: job.id },
        data: {
          status: 'COMPLETED',
          attempts: { increment: 1 },
          lastError: null
        }
      });
    } catch (error) {
      await client.userDeletionJob.update({
        where: { id: job.id },
        data: {
          attempts: { increment: 1 },
          lastError:
            error instanceof Error
              ? error.message.slice(0, 1000)
              : 'Kakao unlink failed'
        }
      });
    }
  }

  const candidates = await client.user.findMany({
    where: {
      deletionStatus: { in: ['PENDING', 'FINALIZING'] },
      deletionScheduledAt: { lte: now }
    },
    select: { id: true },
    orderBy: { deletionScheduledAt: 'asc' },
    take: LIMIT
  });

  let finalized = 0;
  let failed = 0;
  for (const candidate of candidates) {
    try {
      const result = await finalizeUserDeletion(candidate.id);
      if (result.finalized) finalized += 1;
    } catch (error) {
      failed += 1;
      const message =
        error instanceof Error
          ? error.message.slice(0, 1000)
          : 'Unknown finalization error';
      console.error('User deletion finalization failed:', candidate.id, error);
      await client.userDeletionJob.updateMany({
        where: { userId: candidate.id },
        data: { attempts: { increment: 1 }, lastError: message }
      });
    }
  }

  return NextResponse.json({
    ok: true,
    found: candidates.length,
    finalized,
    failed
  });
}
