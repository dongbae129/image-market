import {
  getAuthenticatedAccount,
  isActiveAccount
} from '@libs/server/userAccount';
import { DELETION_GRACE_PERIOD_MS } from '@libs/server/userDeletion';
import { NextResponse } from 'next/server';
import client from '@libs/server/client';
import { isModerationAdmin } from '@libs/server/moderationAccess';

export const dynamic = 'force-dynamic';

export const GET = async () => {
  try {
    const { auth, user } = await getAuthenticatedAccount();
    if (auth.checkError || !auth.userId) {
      return NextResponse.json(
        { ok: false, message: 'need to login' },
        { status: 401 }
      );
    }
    if (!user) {
      return NextResponse.json(
        { ok: false, message: 'not user' },
        { status: 404 }
      );
    }
    if (!isActiveAccount(user)) {
      return NextResponse.json(
        {
          ok: false,
          message: 'account is not active',
          deletionStatus: user.deletionStatus,
          deletionScheduledAt: user.deletionScheduledAt
        },
        { status: 423 }
      );
    }

    const [avatarJob, canModerate] = await Promise.all([
      client.userAvatarJob.findUnique({
        where: {
          userId_revision: { userId: user.id, revision: user.avatarRevision }
        },
        select: { id: true, status: true }
      }),
      isModerationAdmin(user.id)
    ]);
    return NextResponse.json(
      {
        ok: true,
        canModerate,
        deletionGracePeriodMs: DELETION_GRACE_PERIOD_MS,
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          image: user.image,
          avatarSource: user.avatarSource,
          avatarJobId:
            avatarJob &&
            ['CREATED', 'PENDING', 'QUEUED', 'FAILED'].includes(
              avatarJob.status
            )
              ? avatarJob.id
              : undefined,
          emailActive: user.emailActive,
          coin: user.coin,
          bonusCoupon: user.bonusCoupon,
          loginId: user.localUser?.memId ?? user.email,
          providerType: user.socialUser?.type ?? 'LOCAL'
        }
      },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  } catch (error) {
    console.error('Failed to load the authenticated user:', error);
    return NextResponse.json(
      { ok: false, message: 'failed to load user' },
      { status: 500 }
    );
  }
};
