import { createHash, createHmac } from 'crypto';
import type { NextRequest, NextResponse } from 'next/server';
import client from '@libs/server/client';

const COOKIE = 'signupEmailVerification';
export const SIGNUP_CODE_TTL_MS = 10 * 60_000;
export const SIGNUP_PROOF_TTL_MS = 15 * 60_000;
export const SIGNUP_RESEND_MS = 60_000;
export const SIGNUP_SEND_WINDOW_MS = 60 * 60_000;
export const SIGNUP_MAX_SENDS = 5;
export const SIGNUP_MAX_ATTEMPTS = 5;

export const normalizeSignupEmail = (value: unknown) => {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    ? email
    : null;
};

export const hashSignupBrowserToken = (token: string) =>
  createHash('sha256').update(token).digest('hex');

export function hashSignupCode(
  email: string,
  browserHash: string,
  code: string
) {
  const secret = process.env.ACCESS_TOKEN_SECRET;
  if (!secret) throw new Error('ACCESS_TOKEN_SECRET is not configured');
  return createHmac('sha256', secret)
    .update(JSON.stringify(['signup-email', email, browserHash, code]))
    .digest('hex');
}

export function readSignupBrowserHash(request: NextRequest) {
  const token = request.cookies.get(COOKIE)?.value;
  return token && /^[a-f0-9]{64}$/.test(token)
    ? hashSignupBrowserToken(token)
    : null;
}

export async function findVerifiedSignupEmail(
  request: NextRequest,
  email: string
) {
  const browserHash = readSignupBrowserHash(request);
  if (!browserHash) return null;
  return client.signupEmailVerification.findFirst({
    where: {
      email,
      browserHash,
      verifiedAt: { not: null },
      expiresAt: { gt: new Date() }
    },
    select: { browserHash: true }
  });
}

export function setSignupEmailCookie(response: NextResponse, token: string) {
  response.cookies.set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/api/signup',
    maxAge: (SIGNUP_CODE_TTL_MS + SIGNUP_PROOF_TTL_MS) / 1000
  });
}

export function clearSignupEmailCookie(response: NextResponse) {
  response.cookies.set(COOKIE, '', { path: '/api/signup', maxAge: 0 });
}
