/** @jest-environment node */

import { sign, verify, type JwtPayload } from 'jsonwebtoken';
import { generateAndSaveTokens } from '../_lib/tokenService';
import { sessionStore } from '../_lib/sessionStore';
import { POST as backendRestore } from '../user/restore/route';
import { NextRequest, type NextResponse } from 'next/server';
import { proxy } from '../../../proxy';
import { POST as restore } from './restore/route';
import { POST as logout } from './logout/route';

jest.mock('@libs/server/client', () => ({
  user: {
    findUnique: async () => ({ deletionStatus: 'ACTIVE', sessionVersion: 0 })
  }
}));
jest.mock('uuid', () => ({
  v4: () => jest.requireActual('node:crypto').randomUUID()
}));

const env = process.env;
const now = Date.parse('2026-12-01T00:00:00Z');
const secret = 'test-refresh';
const token = sign(
  { userId: '1', refreshIssuer: 'express', exp: now / 1000 + 500 },
  secret
);
const pair = {
  accessToken: sign({ id: 1, exp: now / 1000 + 77 }, 'test-access'),
  newRefreshToken: sign({ id: 1, exp: now / 1000 + 555 }, secret)
};
function request(path: string, refreshToken = token) {
  return new NextRequest('https://front.example.test' + path, {
    headers: { cookie: 'refreshToken=' + refreshToken }
  });
}

function refreshBackend(refreshToken: string) {
  return backendRestore(
    new NextRequest('https://front.example.test/api/user/restore', {
      method: 'POST',
      body: JSON.stringify({ refreshToken })
    })
  );
}

beforeEach(() => {
  process.env = {
    ...env,
    NODE_ENV: 'production',
    EXPRESS_BACKEND_URL: 'https://service.example.test',
    ACCESS_TOKEN_SECRET: 'test-access',
    REFRESH_TOKEN_SECRET: secret
  };
  jest.spyOn(Date, 'now').mockReturnValue(now);
});
afterEach(() => {
  process.env = env;
  jest.restoreAllMocks();
});

function checkCookies(response: NextResponse, seconds: number[]) {
  const headers = response.headers.getSetCookie();
  expect(headers).toHaveLength(2);
  for (const [i, name] of ['accessToken', 'refreshToken'].entries()) {
    const header = headers.find((value) => value.startsWith(name + '='));
    expect(header).toContain('Path=/');
    expect(header).toContain('HttpOnly');
    expect(header).toContain('Secure');
    expect(header).toContain('SameSite=lax');
    expect(header).not.toContain('Domain=');
    expect(header).toContain(
      'Expires=' +
        new Date(seconds[i] ? now + seconds[i] * 1000 : 0).toUTCString()
    );
    if (!seconds[i]) expect(header).toContain(name + '=;');
  }
}

test('CSR and Proxy respect shorter upstream expirations', async () => {
  jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async () => Response.json(pair));
  const csr = await restore(request('/api/auth/restore'));
  const page = await proxy(request('/profile'));
  checkCookies(csr, [77, 555]);
  checkCookies(page, [77, 555]);
  expect(await csr.json()).toEqual({ success: true });
});

test('logout and rejected sessions expire both cookies with the same scope', async () => {
  jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async () => new Response(null, { status: 401 }));
  checkCookies(await logout(request('/api/auth/logout')), [0, 0]);
  checkCookies(await restore(request('/api/auth/restore')), [0, 0]);
  checkCookies(await proxy(request('/profile')), [0, 0]);
  checkCookies(await proxy(request('/signin')), [0, 0]);
});

test('concurrent refreshes rotate once and never clear the winning cookies', async () => {
  const { refreshToken } = await generateAndSaveTokens('1', 0);
  const first = verify(refreshToken, secret) as JwtPayload;
  const refresh = () => restore(request('/api/auth/restore', refreshToken));
  const responses = await Promise.all([refresh(), refresh()]);
  expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
  const winner = responses.find((r) => r.ok)!;
  const next = winner.cookies.get('refreshToken')!.value;
  const rotated = verify(next, secret) as JwtPayload;
  expect(rotated.familyId).toBe(first.familyId);
  expect(rotated.jti).not.toBe(first.jti);
  expect(responses.find((r) => !r.ok)!.headers.has('set-cookie')).toBe(false);
  const late = await refreshBackend(refreshToken);
  expect(late.status).toBe(409);
  expect((await restore(request('/api/auth/restore', next))).status).toBe(200);
});

test('a store failure preserves the session while expiration ends it', async () => {
  const { refreshToken } = await generateAndSaveTokens('1', 0);
  const refresh = () => restore(request('/api/auth/restore', refreshToken));
  jest
    .spyOn(sessionStore, 'rotate')
    .mockRejectedValueOnce(new Error('offline'));
  const failed = await refresh();
  expect(failed.status).toBe(503);
  expect(failed.headers.has('set-cookie')).toBe(false);
  expect((await refresh()).status).toBe(200);
  jest.mocked(Date.now).mockReturnValue(now + 1209600000);
  const expired = await refresh();
  expect(expired.status).toBe(401);
  checkCookies(expired, [0, 0]);
  expect((await refreshBackend(refreshToken)).status).toBe(401);
});

test('logout during rotation closes only the original login', async () => {
  const a = await generateAndSaveTokens('1', 0);
  const b = await generateAndSaveTokens('1', 0);
  const rotated = await restore(request('/api/auth/restore', a.refreshToken));
  const current = rotated.cookies.get('refreshToken')!.value;
  await logout(request('/api/auth/logout', a.refreshToken));
  expect((await refreshBackend(current)).status).toBe(401);
  expect((await refreshBackend(b.refreshToken)).status).toBe(200);
});

test('logout with an expired ancestor cannot revoke a renewed session', async () => {
  const a = await generateAndSaveTokens('1', 0);
  jest.mocked(Date.now).mockReturnValue(now + 60_000);
  const rotated = await restore(request('/api/auth/restore', a.refreshToken));
  const current = rotated.cookies.get('refreshToken')!.value;
  jest.mocked(Date.now).mockReturnValue(now + 1209600000);
  await logout(request('/api/auth/logout', a.refreshToken));
  expect((await refreshBackend(current)).status).toBe(200);
});

test.each([409, 503])(
  'Express refresh status %i preserves local cookies',
  async (status) => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(null, { status }));
    const result = await restore(request('/api/auth/restore'));
    expect(result.status).toBe(status);
    expect(result.headers.has('set-cookie')).toBe(false);
  }
);

test.each([409, 503])(
  'Proxy keeps cookies on refresh status %i',
  async (status) => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(null, { status }));
    const result = await proxy(request('/profile'));
    expect(result.status).toBe(status);
    expect(result.headers.has('set-cookie')).toBe(false);
  }
);
