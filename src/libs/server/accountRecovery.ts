import { createHash } from 'crypto';
import type { NextRequest } from 'next/server';

export const RECOVERY_LINK_TTL_MS = 30 * 60_000;
export const RECOVERY_RESEND_MS = 60_000;

export const hashRecoveryValue = (value: string) =>
  createHash('sha256').update(value).digest('hex');

export const passwordRecoveryFingerprint = (
  email: string,
  passwordHash: string
) => hashRecoveryValue(JSON.stringify([email, passwordHash]));

export function createPasswordResetUrl(request: NextRequest, token: string) {
  const base = process.env.ACCOUNT_RECOVERY_BASE_URL;
  if (!base && process.env.NODE_ENV === 'production')
    throw new Error('ACCOUNT_RECOVERY_BASE_URL is required in production');

  const origin = new URL(base || request.nextUrl.origin);
  if (process.env.NODE_ENV === 'production' && origin.protocol !== 'https:')
    throw new Error('ACCOUNT_RECOVERY_BASE_URL must use HTTPS in production');

  const url = new URL('/help/reset-password', origin);
  url.hash = new URLSearchParams({ token }).toString();
  return url.toString();
}
