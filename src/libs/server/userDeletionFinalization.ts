import { Prisma } from '@prisma/client';
import { dispatchBoardDeletion } from '@libs/server/boardDeletion';
import { getLoginIdDigest } from '@libs/server/userDeletion';
import client from '@libs/server/client';
import {
  createStorageCleanupJob,
  dispatchStorageCleanupJob
} from '@libs/server/storageCleanup';

export async function finalizeUserDeletion(
  userId: number,
  expectedRequestedAt?: Date
) {
  const now = new Date();
  const cutoff = new Date(now);
  cutoff.setFullYear(cutoff.getFullYear() - 5);

  const finalization = await client.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
    const user = await tx.user.findUnique({
      where: { id: userId },
      include: {
        localUser: { select: { memId: true } },
        socialUser: { select: { type: true, socialId: true } }
      }
    });
    if (
      !user ||
      !['PENDING', 'FINALIZING'].includes(user.deletionStatus) ||
      (expectedRequestedAt &&
        (user.deletionStatus !== 'PENDING' ||
          user.deletionRequestedAt?.getTime() !==
            expectedRequestedAt.getTime())) ||
      !user.deletionScheduledAt ||
      user.deletionScheduledAt > new Date()
    ) {
      return { boardIds: [], cleanupJobId: null, shouldDispatch: false };
    }

    if (user.localUser?.memId) {
      await tx.userLoginIdReservation.upsert({
        where: { digest: getLoginIdDigest(user.localUser.memId) },
        create: { digest: getLoginIdDigest(user.localUser.memId) },
        update: {}
      });
    }
    const activeBoards = await tx.board.findMany({
      where: { userId: user.id, deletionStatus: 'ACTIVE' },
      select: { id: true }
    });
    await tx.board.updateMany({
      where: { userId: user.id, deletionStatus: 'ACTIVE' },
      data: { deletionStatus: 'DELETE_PENDING' }
    });
    await tx.product.updateMany({
      where: { userId: user.id },
      data: { saleStatus: 'WITHDRAWN' }
    });
    await tx.payDetail.deleteMany({
      where: { userId: user.id, createdAt: { lt: cutoff } }
    });
    await tx.payDetail.updateMany({
      where: {
        userId: user.id,
        OR: [{ createdAt: null }, { createdAt: { gte: cutoff } }]
      },
      data: { userId: null }
    });
    await tx.emailChangeRequest.deleteMany({ where: { userId: user.id } });
    await tx.accountRecoveryRequest.deleteMany({ where: { userId: user.id } });
    await tx.localUser.deleteMany({ where: { userId: user.id } });
    await tx.socialUser.deleteMany({ where: { userId: user.id } });
    const pendingAvatars = await tx.userAvatarJob.findMany({
      where: { userId, status: { in: ['CREATED', 'PENDING', 'QUEUED'] } },
      select: { tempKey: true, outputKey: true }
    });
    await tx.userAvatarJob.updateMany({
      where: { userId, status: { in: ['CREATED', 'PENDING', 'QUEUED'] } },
      data: { status: 'CANCELLED' }
    });
    const avatarCleanup = await createStorageCleanupJob(tx, {
      baseKeys: [],
      temporaryKeys: pendingAvatars.map((job) => job.tempKey),
      profileKeys: [
        ...(user.profileImageKey ? [user.profileImageKey] : []),
        ...pendingAvatars.map((job) => job.outputKey)
      ]
    });
    await tx.user.update({
      where: { id: user.id },
      data: {
        email: `deleted-${user.id}@deleted.invalid`,
        emailActive: false,
        name: null,
        image: null,
        profileImageKey: null,
        avatarSource: 'DEFAULT',
        avatarRevision: { increment: 1 },
        coin: 0,
        bonusCoupon: 0,
        delete: true,
        deletedAt: new Date(),
        deletionStatus: 'COMPLETED',
        deletionCoinSnapshot: null,
        deletionCouponSnapshot: null,
        deletionProductSnapshot: Prisma.DbNull
      }
    });
    await tx.userDeletionJob.upsert({
      where: { userId: user.id },
      create: {
        userId: user.id,
        provider: user.socialUser?.type ?? null,
        providerUserId: user.socialUser?.socialId ?? null,
        status:
          user.socialUser?.type === 'kakao' ? 'UNLINK_PENDING' : 'BOARD_PENDING'
      },
      update: { lastError: null }
    });
    return {
      boardIds: activeBoards.map((board) => board.id),
      cleanupJobId: avatarCleanup?.id,
      shouldDispatch: true
    };
  });

  if (!finalization.shouldDispatch) return { finalized: false };
  if (finalization.cleanupJobId)
    await dispatchStorageCleanupJob(finalization.cleanupJobId);

  const pendingJob = await client.userDeletionJob.findUnique({
    where: { userId }
  });
  if (pendingJob?.status === 'SCHEDULED') {
    await client.userDeletionJob.update({
      where: { id: pendingJob.id },
      data: {
        status:
          pendingJob.provider === 'kakao' ? 'UNLINK_PENDING' : 'BOARD_PENDING'
      }
    });
  }

  const finalJob = await client.userDeletionJob.findUnique({
    where: { userId }
  });
  if (
    finalJob?.provider === 'kakao' &&
    finalJob.providerUserId &&
    finalJob.status === 'UNLINK_PENDING'
  ) {
    try {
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
          target_id: finalJob.providerUserId
        })
      });
      if (!response.ok)
        throw new Error(`Kakao unlink failed (${response.status})`);
      await client.userDeletionJob.update({
        where: { id: finalJob.id },
        data: {
          status: 'BOARD_PENDING',
          attempts: { increment: 1 },
          lastError: null
        }
      });
    } catch (error) {
      await client.userDeletionJob.update({
        where: { id: finalJob.id },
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

  for (const id of finalization.boardIds)
    await dispatchBoardDeletion({ id, deletionStatus: 'DELETE_PENDING' });

  const job = await client.userDeletionJob.findUnique({ where: { userId } });
  if (job && job.status !== 'UNLINK_PENDING') {
    await client.userDeletionJob.update({
      where: { id: job.id },
      data: { status: 'COMPLETED' }
    });
  }

  return { finalized: true };
}
