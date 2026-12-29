import { decode } from 'jsonwebtoken';
import { cookies } from 'next/headers';
import type { NextResponse } from 'next/server';

type CookieStore = Pick<NextResponse['cookies'], 'set'>;
type AuthCookieLifetimes = { access: number; refresh: number };

export function cookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/'
  };
}

// Only bound cookie lifetime here. Authentication stays with the backend.
function expiration(token: string, now: number, lifetime?: number) {
  const payload = decode(token);
  const exp = typeof payload === 'object' ? payload?.exp : undefined;
  if (!exp || !Number.isSafeInteger(exp) || exp <= now || exp > 8640000000000)
    throw new Error('Invalid session expiration');
  return new Date(Math.min(exp, lifetime ? now + lifetime : exp) * 1000);
}

export function writeAuthCookies(
  store: CookieStore,
  accessToken: string,
  refreshToken: string,
  lifetimes?: AuthCookieLifetimes
) {
  const now = Math.floor(Date.now() / 1000);
  const access = expiration(accessToken, now, lifetimes?.access);
  const refresh = expiration(refreshToken, now, lifetimes?.refresh);
  const options = cookieOptions();
  store.set('accessToken', accessToken, { ...options, expires: access });
  store.set('refreshToken', refreshToken, { ...options, expires: refresh });
}

export async function setAuthCookies(
  accessToken: string,
  refreshToken: string
) {
  writeAuthCookies(await cookies(), accessToken, refreshToken);
}

export function clearAuthCookies<T extends NextResponse>(response: T) {
  const options = { ...cookieOptions(), expires: new Date(0), maxAge: 0 };
  response.cookies.set('accessToken', '', options);
  response.cookies.set('refreshToken', '', options);
  return response;
}
