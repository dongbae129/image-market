import { SendMessageCommand, SQSClient } from '@aws-sdk/client-sqs';
import { HeadObjectCommand, S3Client } from '@aws-sdk/client-s3';
import client from '@libs/server/client';
import { checkAuth } from '@libs/server/auth';
import {
  isActiveSessionAccount,
  sessionAccountSelect
} from '@libs/server/userAccount';
import { NextRequest, NextResponse } from 'next/server';
import { MAX_PROFILE_AVATAR_BYTES } from '@libs/profileAvatar';

const sqs = new SQSClient({ region: process.env.AWS_REGION });
const s3 = new S3Client({ region: process.env.AWS_REGION });

type RouteContext = { params: Promise<{ jobId: string }> };

export async function GET(_request: NextRequest, context: RouteContext) {
  const auth = await checkAuth();
  if (auth.checkError)
    return NextResponse.json(
      { ok: false, message: '로그인이 필요합니다.' },
      { status: 401 }
    );
  const userId = Number(auth.userId);
  const { jobId } = await context.params;
  const job = await client.userAvatarJob.findFirst({
    where: { id: jobId, userId },
    select: {
      id: true,
      status: true,
      updatedAt: true,
      user: { select: sessionAccountSelect }
    }
  });
  if (!job)
    return NextResponse.json(
      { ok: false, message: '이미지 작업을 찾을 수 없습니다.' },
      { status: 404 }
    );
  if (!isActiveSessionAccount(job.user, auth.sessionVersion))
    return NextResponse.json(
      { ok: false, message: '다시 로그인해주세요.' },
      { status: 401 }
    );
  return NextResponse.json({
    ok: true,
    job: {
      id: job.id,
      status: job.status,
      canRetry:
        ['CREATED', 'PENDING'].includes(job.status) ||
        (job.status === 'QUEUED' &&
          Date.now() - job.updatedAt.getTime() >= 5 * 60 * 1000),
      message:
        job.status === 'FAILED'
          ? '이미지 처리에 실패했습니다. 사진을 다시 올려주세요.'
          : job.status === 'COMPLETED'
            ? '프로필 사진을 변경했습니다.'
            : undefined
    }
  });
}

export async function POST(request: NextRequest, context: RouteContext) {
  if (request.headers.get('origin') !== request.nextUrl.origin)
    return NextResponse.json({ ok: false }, { status: 403 });
  const auth = await checkAuth();
  if (auth.checkError)
    return NextResponse.json(
      { ok: false, message: '로그인이 필요합니다.' },
      { status: 401 }
    );
  const userId = Number(auth.userId);
  const { jobId } = await context.params;
  const job = await client.userAvatarJob.findFirst({
    where: { id: jobId, userId },
    select: {
      id: true,
      revision: true,
      tempKey: true,
      status: true,
      attempts: true,
      updatedAt: true,
      user: { select: { avatarRevision: true, ...sessionAccountSelect } }
    }
  });
  if (!job)
    return NextResponse.json(
      { ok: false, message: '이미지 작업을 찾을 수 없습니다.' },
      { status: 404 }
    );
  if (!isActiveSessionAccount(job.user, auth.sessionVersion))
    return NextResponse.json(
      { ok: false, message: '다시 로그인해주세요.' },
      { status: 401 }
    );
  if (job.revision !== job.user.avatarRevision)
    return NextResponse.json(
      { ok: false, message: '더 최근의 사진 변경 요청이 있습니다.' },
      { status: 409 }
    );
  const staleQueue =
    job.status === 'QUEUED' &&
    Date.now() - job.updatedAt.getTime() >= 5 * 60 * 1000;
  if ((job.status === 'QUEUED' && !staleQueue) || job.status === 'COMPLETED')
    return NextResponse.json({ ok: true, status: job.status });
  if (!staleQueue && !['CREATED', 'PENDING'].includes(job.status))
    return NextResponse.json(
      { ok: false, message: '이 이미지 작업은 다시 전송할 수 없습니다.' },
      { status: 409 }
    );

  if (job.status === 'CREATED') {
    try {
      const object = await s3.send(
        new HeadObjectCommand({
          Bucket: process.env.AWS_S3_BUCKET_NAME,
          Key: job.tempKey
        })
      );
      if (
        !object.ContentLength ||
        object.ContentLength > MAX_PROFILE_AVATAR_BYTES
      )
        return NextResponse.json(
          { ok: false, message: '1MB 이하의 사진을 다시 올려주세요.' },
          { status: 400 }
        );
    } catch (error) {
      console.error('Could not verify profile image upload:', job.id, error);
      return NextResponse.json(
        {
          ok: false,
          message: '업로드한 사진을 확인할 수 없습니다. 사진을 다시 올려주세요.'
        },
        { status: 409 }
      );
    }
  }

  const queued = await client.userAvatarJob.updateMany({
    where: { id: job.id, userId, status: job.status, updatedAt: job.updatedAt },
    data: { status: 'QUEUED', attempts: { increment: 1 }, lastError: null }
  });
  if (queued.count !== 1) {
    const current = await client.userAvatarJob.findUnique({
      where: { id: job.id },
      select: { status: true }
    });
    if (current?.status === 'QUEUED' || current?.status === 'COMPLETED')
      return NextResponse.json({ ok: true, status: current.status });
    return NextResponse.json(
      { ok: false, message: '이미지 작업 상태가 변경되었습니다.' },
      { status: 409 }
    );
  }

  try {
    const queueUrl = process.env.AWS_SQS_QUEUE_URL;
    if (!queueUrl) throw new Error('AWS_SQS_QUEUE_URL is not configured');
    await sqs.send(
      new SendMessageCommand({
        QueueUrl: queueUrl,
        MessageBody: JSON.stringify({
          operation: 'PROCESS_PROFILE_IMAGE',
          jobId: job.id
        })
      })
    );
    return NextResponse.json({ ok: true, status: 'QUEUED' }, { status: 202 });
  } catch (error) {
    await client.userAvatarJob.updateMany({
      where: {
        id: job.id,
        userId,
        status: 'QUEUED',
        attempts: job.attempts + 1
      },
      data: {
        status: 'PENDING',
        lastError:
          error instanceof Error
            ? error.message.slice(0, 1000)
            : 'Could not dispatch profile image job'
      }
    });
    console.error('Could not dispatch profile image job:', job.id, error);
    return NextResponse.json(
      {
        ok: false,
        message: '이미지 처리 요청을 보내지 못했습니다. 다시 시도해주세요.'
      },
      { status: 503 }
    );
  }
}
