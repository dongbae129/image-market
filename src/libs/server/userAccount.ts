import { checkAuth } from '@libs/server/auth';
import client from '@libs/server/client';

export const getAuthenticatedAccount = async () => {
  const auth = await checkAuth();
  const userId = Number(auth.userId);

  if (auth.checkError || !Number.isSafeInteger(userId) || userId <= 0) {
    return { auth, user: null };
  }

  const user = await client.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      email: true,
      image: true,
      avatarSource: true,
      avatarRevision: true,
      emailActive: true,
      coin: true,
      bonusCoupon: true,
      delete: true,
      deletionStatus: true,
      deletionRequestedAt: true,
      deletionScheduledAt: true,
      deletedAt: true,
      localUser: { select: { memId: true } },
      socialUser: { select: { type: true, socialId: true } }
    }
  });

  return { auth, user };
};

export const isActiveAccount = (
  user: {
    delete: boolean;
    deletionStatus: string;
    deletedAt: Date | null;
  } | null
) =>
  Boolean(
    user &&
      !user.delete &&
      user.deletionStatus === 'ACTIVE' &&
      user.deletedAt === null
  );

export const isPendingDeletion = (user: { deletionStatus: string } | null) =>
  user?.deletionStatus === 'PENDING';
