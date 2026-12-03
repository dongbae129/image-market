import { checkAuth } from '@libs/server/auth';
import client from '@libs/server/client';

export const sessionAccountSelect = {
  delete: true,
  deletionStatus: true,
  deletedAt: true,
  sessionVersion: true
} as const;

type SessionAccount = {
  delete: boolean;
  deletionStatus: string;
  deletedAt: Date | null;
  sessionVersion: number;
};

export const isActiveSessionAccount = <T extends SessionAccount>(
  user: T | null,
  sessionVersion: number
): user is T =>
  Boolean(
    user && user.sessionVersion === sessionVersion && isActiveAccount(user)
  );

export const checkActiveSession = async (): Promise<
  Awaited<ReturnType<typeof checkAuth>>
> => {
  const auth = await checkAuth();
  if (auth.checkError) return auth;
  const user = await client.user.findUnique({
    where: { id: Number(auth.userId) },
    select: sessionAccountSelect
  });
  return isActiveSessionAccount(user, auth.sessionVersion)
    ? auth
    : {
        checkError: true,
        message: 'session has expired or account is inactive'
      };
};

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
      ...sessionAccountSelect,
      deletionRequestedAt: true,
      deletionScheduledAt: true,
      localUser: { select: { memId: true } },
      socialUser: { select: { type: true, socialId: true } }
    }
  });

  if (!isActiveSessionAccount(user, auth.sessionVersion))
    return {
      auth: {
        checkError: true as const,
        message: 'session has expired or account is inactive'
      },
      user: null
    };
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
