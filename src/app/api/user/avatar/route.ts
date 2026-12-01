import { S3Client } from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { v4 as uuidv4 } from 'uuid';
import client from '@libs/server/client';
import {
  getAuthenticatedAccount,
  isActiveAccount
} from '@libs/server/userAccount';
import {
  createStorageCleanupJob,
  dispatchStorageCleanupJob
} from '@libs/server/storageCleanup';
import { NextRequest, NextResponse } from 'next/server';
import { MAX_PROFILE_AVATAR_BYTES } from '@libs/profileAvatar';

const DEFAULT_AVATAR_URL = '/localimages/default-avatar.svg';
const IMAGE_TYPES = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/avif': 'avif'
} as const;

type SupportedImageType = keyof typeof IMAGE_TYPES;

const getActiveUserId = async () => {
  const { auth, user } = await getAuthenticatedAccount();
  if (auth.checkError || !auth.userId || !user || !isActiveAccount(user))
    return null;
  return Number(auth.userId);
};

export async function POST(request: NextRequest) {
  if (request.headers.get('origin') !== request.nextUrl.origin)
    return NextResponse.json({ ok: false }, { status: 403 });
  const userId = await getActiveUserId();
  if (!userId)
    return NextResponse.json(
      { ok: false, message: '로그인이 필요합니다.' },
      { status: 401 }
    );

  let contentType: SupportedImageType;
  try {
    const body = (await request.json()) as { contentType?: string };
    if (typeof body.contentType !== 'string' ||
        !Object.prototype.hasOwnProperty.call(IMAGE_TYPES, body.contentType))
      return NextResponse.json(
        { ok: false, message: 'JPEG, PNG, WebP, AVIF 이미지만 올릴 수 있습니다.' },
        { status: 400 }
      );
    contentType = body.contentType as SupportedImageType;
  } catch {
    return NextResponse.json(
      { ok: false, message: '요청 형식이 올바르지 않습니다.' },
      { status: 400 }
    );
  }

  const jobId = uuidv4();
  const extension = IMAGE_TYPES[contentType];
  const tempKey = `temp/profile-${jobId}.${extension}`;
  const outputKey = `profile/256x/${jobId}.webp`;
  let job;
  try {
    job = await client.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
      const user = await tx.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          delete: true,
          deletedAt: true,
          deletionStatus: true,
          profileImageKey: true,
          avatarRevision: true
        }
      });
      if (
        !user ||
        user.delete ||
        user.deletedAt ||
        user.deletionStatus !== 'ACTIVE'
      )
        throw new Error('ACCOUNT_NOT_ACTIVE');

      const revision = user.avatarRevision + 1;
      await tx.user.update({
        where: { id: user.id },
        data: { avatarRevision: revision }
      });
      return tx.userAvatarJob.create({
        data: {
          id: jobId,
          userId,
          revision,
          tempKey,
          outputKey,
          previousKey: user.profileImageKey
        }
      });
    });

    const s3 = new S3Client({ region: process.env.AWS_REGION });
    const { url, fields } = await createPresignedPost(s3, {
      Bucket: process.env.AWS_S3_BUCKET_NAME!,
      Key: tempKey,
      Conditions: [
        ['content-length-range', 1, MAX_PROFILE_AVATAR_BYTES],
        ['eq', '$Content-Type', contentType]
      ],
      Fields: { 'Content-Type': contentType },
      Expires: 60
    });
    return NextResponse.json({
      ok: true,
      jobId,
      url,
      fields,
      maxBytes: MAX_PROFILE_AVATAR_BYTES
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'ACCOUNT_NOT_ACTIVE')
      return NextResponse.json(
        { ok: false, message: '사용할 수 없는 계정입니다.' },
        { status: 423 }
      );
    if (job)
      await client.userAvatarJob.updateMany({
        where: { id: job.id, status: 'CREATED' },
        data: {
          status: 'FAILED',
          attempts: { increment: 1 },
          lastError: 'Could not create S3 upload ticket'
        }
      });
    console.error('Could not create profile image upload ticket:', error);
    return NextResponse.json(
      { ok: false, message: '프로필 사진 업로드를 준비하지 못했습니다.' },
      { status: 503 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  if (request.headers.get('origin') !== request.nextUrl.origin)
    return NextResponse.json({ ok: false }, { status: 403 });
  const userId = await getActiveUserId();
  if (!userId)
    return NextResponse.json(
      { ok: false, message: '로그인이 필요합니다.' },
      { status: 401 }
    );

  try {
    const cleanupJob = await client.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
      const user = await tx.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          delete: true,
          deletedAt: true,
          deletionStatus: true,
          profileImageKey: true,
          avatarRevision: true
        }
      });
      if (
        !user ||
        user.delete ||
        user.deletedAt ||
        user.deletionStatus !== 'ACTIVE'
      )
        throw new Error('ACCOUNT_NOT_ACTIVE');

      const pendingJobs = await tx.userAvatarJob.findMany({
        where: {
          userId,
          status: { in: ['CREATED', 'PENDING', 'QUEUED'] }
        },
        select: { tempKey: true, outputKey: true }
      });
      await tx.userAvatarJob.updateMany({
        where: {
          userId,
          status: { in: ['CREATED', 'PENDING', 'QUEUED'] }
        },
        data: { status: 'CANCELLED' }
      });
      await tx.user.update({
        where: { id: userId },
        data: {
          image: DEFAULT_AVATAR_URL,
          avatarSource: 'DEFAULT',
          profileImageKey: null,
          avatarRevision: { increment: 1 }
        }
      });
      return createStorageCleanupJob(tx, {
        baseKeys: [],
        temporaryKeys: pendingJobs.map((pending) => pending.tempKey),
        profileKeys: [
          ...(user.profileImageKey ? [user.profileImageKey] : []),
          ...pendingJobs.map((pending) => pending.outputKey)
        ]
      });
    });
    const cleanupDispatched = cleanupJob
      ? await dispatchStorageCleanupJob(cleanupJob.id)
      : true;
    return NextResponse.json({
      ok: true,
      image: DEFAULT_AVATAR_URL,
      cleanupPending: !cleanupDispatched
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'ACCOUNT_NOT_ACTIVE')
      return NextResponse.json(
        { ok: false, message: '사용할 수 없는 계정입니다.' },
        { status: 423 }
      );
    console.error('Could not reset profile image:', error);
    return NextResponse.json(
      { ok: false, message: '기본 프로필 이미지로 변경하지 못했습니다.' },
      { status: 500 }
    );
  }
}
