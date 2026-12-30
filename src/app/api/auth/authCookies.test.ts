/** @jest-environment node */

import { sign, verify, type JwtPayload } from 'jsonwebtoken';
import { generateAndSaveTokens } from '../_lib/tokenService';
import { sessionStore } from '../_lib/sessionStore';
import client from '@libs/server/client';
import { POST as backendRestore } from '../user/restore/route';
import { NextRequest, type NextResponse } from 'next/server';
import { proxy } from '../../../proxy';
import { POST as restore } from './restore/route';
import { POST as sessionState } from './session-state/route';
import { POST as logout } from './logout/route';

jest.mock('@libs/server/client', () => ({
  user: {
    findUnique: jest.fn()
  }
}));
jest.mock('uuid', () => ({
  v4: () => jest.requireActual('node:crypto').randomUUID()
}));

const env = process.env;
const now = Date.parse('2026-12-01T00:00:00Z');
const secret = 'test-refresh';
const origin = 'https://front.example.test';
const authorization = 'Bearer test-server-key';
const account = {
  delete: false,
  deletionStatus: 'ACTIVE',
  deletedAt: null,
  sessionVersion: 0
};
const lookup = client.user.findUnique as jest.Mock;
const token = sign(
  { userId: '1', refreshIssuer: 'express', exp: now / 1000 + 500 },
  secret
);
const pair = {
  accessToken: sign({ id: 1, exp: now / 1000 + 77 }, 'test-access'),
  newRefreshToken: sign({ id: 1, exp: now / 1000 + 555 }, secret)
};
function request(path: string, refreshToken = token, accessToken?: string) {
  return new NextRequest(origin + path, {
    headers: {
      authorization: 'Bearer browser-value',
      cookie:
        'other=private; refreshToken=' +
        refreshToken +
        (accessToken ? '; accessToken=' + accessToken : '')
    }
  });
}

function refreshBackend(refreshToken: string, key = authorization) {
  return backendRestore(
    new NextRequest(origin + '/api/user/restore', {
      method: 'POST',
      headers: key ? { authorization: key } : {},
      body: JSON.stringify({ refreshToken })
    })
  );
}

function state(body: object) {
  return sessionState(
    new NextRequest(origin + '/api/auth/session-state', {
      method: 'POST',
      headers: { authorization },
      body: JSON.stringify(body)
    })
  );
}

beforeEach(() => {
  process.env = {
    ...env,
    NODE_ENV: 'production',
    EXPRESS_BACKEND_URL: origin,
    AUTH_BFF_SECRET: 'test-server-key',
    ACCESS_TOKEN_SECRET: 'test-access',
    REFRESH_TOKEN_SECRET: secret
  };
  lookup.mockReset().mockResolvedValue(account);
  jest.spyOn(Date, 'now').mockReturnValue(now);
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    const req = new NextRequest(new Request(url, init));
    if (req.nextUrl.pathname === '/api/auth/session-state')
      return sessionState(req);
    return backendRestore(req);
  });
});
afterEach(() => {
  process.env = env;
  jest.restoreAllMocks();
});

function checkCookies(response: NextResponse, seconds: number[]) {
  const headers = response.headers.getSetCookie();
  expect(headers).toHaveLength(2);
  ['accessToken', 'refreshToken'].forEach((name, i) => {
    const header = headers.find((value) => value.startsWith(name + '='));
    expect(header).toContain('Path=/');
    expect(header).toContain('HttpOnly');
    expect(header).toContain('Secure');
    expect(header).toContain('SameSite=lax');
    expect(header).not.toContain('Domain=');
    expect(header).toContain(
      'Expires=' +
        new Date(seconds[i] ? Date.now() + seconds[i] * 1000 : 0).toUTCString()
    );
    if (!seconds[i]) expect(header).toContain(name + '=;');
  });
}

test.each([origin, 'https://service.example.test'])(
  'CSR and Proxy relay only the refresh cookie to %s and respect shorter expirations',
  async (backend) => {
    process.env.EXPRESS_BACKEND_URL = backend;
    jest.mocked(fetch).mockImplementation(async () => Response.json(pair));
    const csr = await restore(request('/api/auth/restore'));
    const page = await proxy(request('/profile'));
    expect(fetch).toHaveBeenCalledTimes(2);
    for (const [url, init] of jest.mocked(fetch).mock.calls) {
      expect(String(url)).toBe(backend + '/api/user/restore');
      expect(init).toMatchObject({
        method: 'POST',
        cache: 'no-store',
        redirect: 'error',
        body: JSON.stringify({ refreshToken: token })
      });
      expect(init?.headers).toEqual({
        'Content-Type': 'application/json',
        Authorization: authorization
      });
    }
    checkCookies(csr, [77, 555]);
    checkCookies(page, [77, 555]);
    expect(csr.cookies.get('refreshToken')?.value).toBe(pair.newRefreshToken);
    expect(await csr.json()).toEqual({ success: true });
  }
);

test('logout expires both cookies but a late rejection cannot erase a newer login', async () => {
  const { refreshToken } = await generateAndSaveTokens('1', 0);
  checkCookies(await logout(request('/api/auth/logout', refreshToken)), [0, 0]);
  const rejected = await restore(request('/api/auth/restore', refreshToken));
  expect(rejected.status).toBe(401);
  expect(rejected.headers.has('set-cookie')).toBe(false);
  for (const path of ['/', '/profile', '/signin']) {
    const response = await proxy(request(path, refreshToken));
    expect(response.headers.has('set-cookie')).toBe(false);
    expect(response.headers.has('location')).toBe(false);
    expect(response.headers.get('x-middleware-request-cookie')).toBe(
      'other=private'
    );
  }
  const admin = await proxy(request('/admin', refreshToken));
  expect(admin.headers.get('location')).toBe(origin + '/signin');
  expect(admin.headers.has('set-cookie')).toBe(false);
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
  expect(expired.headers.has('set-cookie')).toBe(false);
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
  'refresh status %i preserves cookies and exposes only its public error code',
  async (status) => {
    jest.mocked(fetch).mockResolvedValue(new Response(null, { status }));
    const result = await restore(request('/api/auth/restore'));
    expect(result.status).toBe(status);
    expect(await result.json()).toEqual({
      success: false,
      code: status === 409 ? 'duplicate' : 'unavailable'
    });
    expect(result.headers.has('set-cookie')).toBe(false);
  }
);

test.each([409, 503])(
  'Proxy keeps cookies on refresh status %i',
  async (status) => {
    jest.mocked(fetch).mockResolvedValue(new Response(null, { status }));
    const result = await proxy(request('/profile'));
    expect(result.status).toBe(status);
    expect(result.headers.has('set-cookie')).toBe(false);
    expect(await result.text()).toContain('다시');
  }
);

test.each(['', 'Bearer wrong'])(
  'a valid refresh cannot be rotated with key "%s"',
  async (key) => {
    const { refreshToken } = await generateAndSaveTokens('1', 0);
    const blocked = await refreshBackend(refreshToken, key);
    expect(blocked.status).toBe(403);
    expect(await blocked.json()).toEqual({ code: 'BFF_REQUIRED' });
    const stateResponse = await sessionState(
      new NextRequest(origin + '/api/auth/session-state', {
        method: 'POST',
        headers: { authorization: key },
        body: JSON.stringify({ refreshToken })
      })
    );
    expect(stateResponse.status).toBe(403);
    expect(lookup).not.toHaveBeenCalled();
    const success = await refreshBackend(refreshToken);
    expect(success.status).toBe(200);
    expect(success.headers.get('cache-control')).toBe('no-store');
    expect(success.headers.has('set-cookie')).toBe(false);
  }
);

test('missing server secret fails closed before any account or session work', async () => {
  const { refreshToken } = await generateAndSaveTokens('1', 0);
  delete process.env.AUTH_BFF_SECRET;
  const results = await Promise.all([
    refreshBackend(refreshToken),
    restore(request('/api/auth/restore', refreshToken)),
    proxy(request('/admin', refreshToken))
  ]);
  for (const result of results) {
    expect(result.status).toBe(503);
    expect(result.headers.has('set-cookie')).toBe(false);
  }
  expect(lookup).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

test.each([
  [
    'server key rejection',
    () => Response.json({ code: 'BFF_REQUIRED' }, { status: 403 })
  ],
  ['unexpected 401', () => Response.json({}, { status: 401 })],
  [
    'bad token pair',
    () => Response.json({ ...pair, newRefreshToken: 'invalid' })
  ],
  ['upstream outage', () => new Response(null, { status: 502 })],
  [
    'network error',
    () => {
      throw new Error('offline');
    }
  ]
] as const)(
  '%s preserves cookies and returns a service error',
  async (_, response) => {
    jest.mocked(fetch).mockImplementation(async () => response());
    for (const result of [
      await restore(request('/api/auth/restore')),
      await proxy(request('/admin')),
      await proxy(request('/signup'))
    ]) {
      expect(result.status).toBe(503);
      expect(result.headers.has('set-cookie')).toBe(false);
      expect(result.headers.has('location')).toBe(false);
    }
  }
);

test('bad input, invalid signatures, and other token purposes cannot rotate a session', async () => {
  const malformed = await backendRestore(
    new NextRequest(origin + '/api/user/restore', {
      method: 'POST',
      headers: { authorization },
      body: '{'
    })
  );
  expect(malformed.status).toBe(400);
  expect((await refreshBackend('invalid')).status).toBe(401);
  const { refreshToken } = await generateAndSaveTokens('1', 0);
  const challenge = sign(
    { ...(verify(refreshToken, secret) as JwtPayload), purpose: 'decision' },
    secret
  );
  expect((await refreshBackend(challenge)).status).toBe(401);
  expect(lookup).not.toHaveBeenCalled();
  expect((await refreshBackend(refreshToken)).status).toBe(200);
});

test('inactive accounts and old versions cannot rotate or become active on the sign-in page', async () => {
  const tokens = await generateAndSaveTokens('1', 0);
  for (const [user, status] of [
    [{ ...account, deletionStatus: 'PENDING' }, 423],
    [{ ...account, delete: true }, 423],
    [{ ...account, sessionVersion: 1 }, 401]
  ] as const) {
    lookup.mockResolvedValue(user);
    const result = await restore(
      request('/api/auth/restore', tokens.refreshToken)
    );
    expect(result.status).toBe(status);
    expect(result.headers.has('set-cookie')).toBe(false);
    expect((await state(tokens)).status).toBe(401);
  }
  lookup.mockResolvedValue(account);
  expect((await refreshBackend(tokens.refreshToken)).status).toBe(200);
});

test('session-state checks the current family even alongside a valid access token and never rotates', async () => {
  const tokens = await generateAndSaveTokens('1', 0);
  expect((await state({ accessToken: tokens.accessToken })).status).toBe(200);
  expect((await state(tokens)).status).toBe(200);
  const rotated = await refreshBackend(tokens.refreshToken);
  const { newRefreshToken } = await rotated.json();
  expect((await state(tokens)).status).toBe(409);
  jest.mocked(Date.now).mockReturnValue(now + 15_000);
  expect((await state(tokens)).status).toBe(401);
  expect((await state({ refreshToken: newRefreshToken })).status).toBe(200);
  await logout(request('/api/auth/logout', tokens.refreshToken));
  expect(
    (await state({ ...tokens, refreshToken: newRefreshToken })).status
  ).toBe(401);
  const login = await proxy(
    request('/signin', newRefreshToken, tokens.accessToken)
  );
  expect(login.headers.has('location')).toBe(false);
  expect(login.headers.has('set-cookie')).toBe(false);
});

test('Proxy refreshes an expired access JWT still present in the request and passes the pair to SSR', async () => {
  const { accessToken, refreshToken } = await generateAndSaveTokens('1', 0);
  await proxy(request('/admin', refreshToken, accessToken));
  expect(fetch).not.toHaveBeenCalled();
  jest.mocked(Date.now).mockReturnValue(now + 900_000);
  const renewed = await proxy(request('/admin', refreshToken, accessToken));
  checkCookies(renewed, [900, 1209600]);
  const forwarded = renewed.headers.get('x-middleware-request-cookie');
  expect(forwarded).toContain('other=private');
  expect(forwarded).toContain(
    'accessToken=' + renewed.cookies.get('accessToken')!.value
  );
  expect(forwarded).toContain(
    'refreshToken=' + renewed.cookies.get('refreshToken')!.value
  );
});

test('a Proxy and CSR race has one winner, and logout before a pending rotation prevents renewal', async () => {
  const { refreshToken } = await generateAndSaveTokens('1', 0);
  const results = await Promise.all([
    proxy(request('/admin', refreshToken)),
    restore(request('/api/auth/restore', refreshToken))
  ]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(results.find((r) => !r.ok)!.headers.has('set-cookie')).toBe(false);
  const current = results.find((r) => r.ok)!.cookies.get('refreshToken')!.value;
  lookup.mockImplementationOnce(async () => {
    await logout(request('/api/auth/logout', current));
    return account;
  });
  const pending = await restore(request('/api/auth/restore', current));
  expect(pending.status).toBe(401);
  expect(pending.headers.has('set-cookie')).toBe(false);
});

test('DB and store outages do not discard cookies or redirect to sign-in, and can recover', async () => {
  const { refreshToken } = await generateAndSaveTokens('1', 0);
  lookup.mockRejectedValueOnce(new Error('offline'));
  const failed = await restore(request('/api/auth/restore', refreshToken));
  expect(failed.status).toBe(503);
  expect(failed.headers.has('set-cookie')).toBe(false);
  jest.spyOn(sessionStore, 'check').mockRejectedValueOnce(new Error('offline'));
  const page = () => proxy(request('/signin', refreshToken));
  const unavailable = await page();
  expect(unavailable.status).toBe(503);
  expect(unavailable.headers.has('set-cookie')).toBe(false);
  expect((await page()).headers.get('location')).toBe(origin + '/');
  expect((await refreshBackend(refreshToken)).status).toBe(200);
});
