import { createHmac } from 'crypto';
import { sign, verify } from 'jsonwebtoken';

const DEFAULT_DELETION_GRACE_PERIOD_MS = 7 * 24 * 60 * 60 * 1000;
const configuredDeletionGracePeriodMs = Number(
  process.env.ACCOUNT_DELETION_GRACE_PERIOD_MS
);

export const DELETION_GRACE_PERIOD_MS =
  Number.isSafeInteger(configuredDeletionGracePeriodMs) &&
  configuredDeletionGracePeriodMs > 0
    ? configuredDeletionGracePeriodMs
    : DEFAULT_DELETION_GRACE_PERIOD_MS;
export const DELETION_LOGIN_CHALLENGE_MINUTES = 10;

export const getLoginIdDigest = (loginId: string) => {
  const secret = process.env.ACCOUNT_ID_HMAC_SECRET;
  if (!secret) {
    throw new Error('ACCOUNT_ID_HMAC_SECRET is not configured');
  }
  return createHmac('sha256', secret)
    .update(loginId.normalize('NFC'))
    .digest('hex');
};

export const createDeletionLoginChallenge = (
  userId: number,
  deletionRequestedAt: Date
) =>
  sign(
    {
      purpose: 'pending-account-decision',
      userId,
      requestedAtMs: deletionRequestedAt.getTime()
    },
    process.env.ACCESS_TOKEN_SECRET!,
    { expiresIn: DELETION_LOGIN_CHALLENGE_MINUTES * 60 }
  );

export const createDeletionReauthState = (userId: number) =>
  sign(
    { purpose: 'account-deletion-reauth', userId },
    process.env.ACCESS_TOKEN_SECRET!,
    { expiresIn: '10m' }
  );

export const readDeletionReauthState = (token: string) => {
  const decoded = verify(token, process.env.ACCESS_TOKEN_SECRET!) as {
    purpose?: string;
    userId?: number;
  };
  if (
    decoded.purpose !== 'account-deletion-reauth' ||
    !Number.isSafeInteger(decoded.userId) ||
    !decoded.userId ||
    decoded.userId <= 0
  )
    throw new Error('invalid deletion re-auth state');
  return decoded.userId;
};

export const createDeletionReauthProof = (userId: number) =>
  sign(
    { purpose: 'account-deletion-reauth-proof', userId },
    process.env.ACCESS_TOKEN_SECRET!,
    { expiresIn: '10m' }
  );

export const readDeletionReauthProof = (token: string) => {
  const decoded = verify(token, process.env.ACCESS_TOKEN_SECRET!) as {
    purpose?: string;
    userId?: number;
  };
  if (
    decoded.purpose !== 'account-deletion-reauth-proof' ||
    !Number.isSafeInteger(decoded.userId) ||
    !decoded.userId ||
    decoded.userId <= 0
  )
    throw new Error('invalid deletion re-auth proof');
  return decoded.userId;
};

export const createEmailReauthState = (userId: number) =>
  sign(
    { purpose: 'account-email-change-reauth', userId },
    process.env.ACCESS_TOKEN_SECRET!,
    { expiresIn: '10m' }
  );

export const readEmailReauthState = (token: string) => {
  const decoded = verify(token, process.env.ACCESS_TOKEN_SECRET!) as {
    purpose?: string;
    userId?: number;
  };
  if (
    decoded.purpose !== 'account-email-change-reauth' ||
    !Number.isSafeInteger(decoded.userId) ||
    !decoded.userId ||
    decoded.userId <= 0
  )
    throw new Error('invalid email re-auth state');
  return decoded.userId;
};

export const createEmailReauthProof = (userId: number) =>
  sign(
    { purpose: 'account-email-change-reauth-proof', userId },
    process.env.ACCESS_TOKEN_SECRET!,
    { expiresIn: '10m' }
  );

export const readEmailReauthProof = (token: string) => {
  const decoded = verify(token, process.env.ACCESS_TOKEN_SECRET!) as {
    purpose?: string;
    userId?: number;
  };
  if (
    decoded.purpose !== 'account-email-change-reauth-proof' ||
    !Number.isSafeInteger(decoded.userId) ||
    !decoded.userId ||
    decoded.userId <= 0
  )
    throw new Error('invalid email re-auth proof');
  return decoded.userId;
};

export const readDeletionLoginChallenge = (token: string) => {
  const decoded = verify(token, process.env.ACCESS_TOKEN_SECRET!) as {
    purpose?: string;
    userId?: number;
    requestedAtMs?: number;
  };
  if (
    decoded.purpose !== 'pending-account-decision' ||
    !Number.isSafeInteger(decoded.userId) ||
    !decoded.userId ||
    decoded.userId <= 0 ||
    !decoded.requestedAtMs ||
    !Number.isSafeInteger(decoded.requestedAtMs) ||
    decoded.requestedAtMs <= 0 ||
    decoded.requestedAtMs > 8_640_000_000_000_000
  ) {
    throw new Error('invalid deletion cancellation challenge');
  }
  return {
    userId: decoded.userId,
    deletionRequestedAt: new Date(decoded.requestedAtMs)
  };
};
