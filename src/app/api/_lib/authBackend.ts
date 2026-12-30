import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';

type AuthEndpoint =
  | '/api/authlogin'
  | '/api/authlogout'
  | '/api/user/restore'
  | '/api/auth/session-state';

// Never derive the destination or the service credentials from the incoming request.
export function postAuthBackend(path: AuthEndpoint, body: object) {
  const backend = process.env.EXPRESS_BACKEND_URL;
  const secret = process.env.AUTH_BFF_SECRET;
  if (!backend || !secret)
    throw new Error('Missing authentication configuration');
  return fetch(new URL(path, backend), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${secret}`
    },
    body: JSON.stringify(body),
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(10_000)
  });
}

export function authReply(data: object, status: number) {
  return NextResponse.json(data, {
    status,
    headers: { 'Cache-Control': 'no-store' }
  });
}

export function requireBff(request: Request) {
  const secret = process.env.AUTH_BFF_SECRET;
  if (!secret) return authReply({ code: 'UNAVAILABLE' }, 503);

  const expected = Buffer.from(`Bearer ${secret}`);
  const provided = Buffer.from(request.headers.get('authorization') ?? '');
  if (
    provided.length !== expected.length ||
    !timingSafeEqual(provided, expected)
  )
    return authReply({ code: 'BFF_REQUIRED' }, 403);
}
