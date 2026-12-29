/** @jest-environment node */

import { sign } from 'jsonwebtoken';
import { NextRequest } from 'next/server';
import { POST } from './route';

const now = Date.parse('2026-12-01T00:00:00Z');

const loginOrigin = 'http://localhost:3100';
const credentials = { userId: 'test-account', password: 'test-password' };
const originalEnv = process.env;
const session = {
  accessToken: sign({ exp: now / 1000 + 300 }, 'access'),
  refreshToken: sign({ exp: now / 1000 + 1111 }, 'refresh'),
  acEx: 120,
  reEx: 1200
};

beforeEach(() => {
  process.env = {
    ...originalEnv,
    EXPRESS_BACKEND_URL: loginOrigin,
    AUTH_BFF_SECRET: 'test-bff-secret'
  };
  jest.spyOn(Date, 'now').mockReturnValue(now);
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.resetAllMocks();
  process.env = originalEnv;
});

function login(body = JSON.stringify(credentials)) {
  return POST(
    new NextRequest(`${loginOrigin}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        authorization: 'Bearer browser-value',
        cookie: 'refreshToken=browser-cookie'
      },
      body
    })
  );
}

test.each([loginOrigin, 'https://backend.example.test'])(
  'relays credentials once to %s and copies backend tokens only into cookies',
  async (backend) => {
    process.env.EXPRESS_BACKEND_URL = backend;
    const fetch = jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json(
        { ...session, password: credentials.password },
        {
          headers: { 'Set-Cookie': 'unexpected=upstream' }
        }
      )
    );
    const response = await login(
      JSON.stringify({ ...credentials, extra: true })
    );

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(
      new URL('/api/authlogin', backend),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify(credentials),
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer test-bff-secret'
        },
        redirect: 'error',
        cache: 'no-store'
      })
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true });
    expect(response.cookies.get('unexpected')).toBeUndefined();
    const headers = response.headers.getSetCookie();
    expect(headers).toHaveLength(2);
    for (const [index, name] of (
      ['accessToken', 'refreshToken'] as const
    ).entries()) {
      const header = headers.find((value) => value.startsWith(name + '='));
      expect(header).toContain(name + '=' + session[name]);
      expect(header).toContain('Path=/');
      expect(header).toContain('SameSite=lax');
      expect(header).toContain('HttpOnly');
      expect(header).not.toContain('Secure');
      expect(header).not.toContain('Domain=');
      expect(header).toContain(
        'Expires=' + new Date(now + [120, 1111][index] * 1000).toUTCString()
      );
    }
  }
);

test.each(['{', 'null', '{"userId":"sample","password":3}'])(
  'rejects invalid input %s before sending credentials',
  async (body) => {
    const fetch = jest.spyOn(globalThis, 'fetch');
    const response = await login(body);
    expect(response.status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
    expect(response.cookies.getAll()).toHaveLength(0);
  }
);

test.each(['EXPRESS_BACKEND_URL', 'AUTH_BFF_SECRET'])(
  'requires server configuration %s',
  async (key) => {
    delete process.env[key];
    const fetch = jest.spyOn(globalThis, 'fetch');
    const response = await login();
    expect(response.status).toBe(503);
    expect(fetch).not.toHaveBeenCalled();
    expect(response.cookies.getAll()).toHaveLength(0);
  }
);

test.each([
  { status: 401, code: 'INVALID_CREDENTIALS' },
  { status: 403, code: 'ACCOUNT_DELETED' }
])(
  'handles $code without forwarding backend details',
  async ({ status, code }) => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(
        Response.json({ code, message: credentials.password }, { status })
      );
    const response = await login();
    expect(response.status).toBe(status);
    expect(await response.text()).not.toContain(credentials.password);
    expect(response.cookies.getAll()).toHaveLength(0);
  }
);

test.each([false, true])(
  'sets only the decision cookie and clears session cookies (expired: %s)',
  async (deletionExpired) => {
    const decision = {
      pendingDeletion: true,
      deletionRequestedAt: '2026-06-01T00:00:00.000Z',
      deletionScheduledAt: '2026-06-08T00:00:00.000Z',
      deletionExpired
    };
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json(
        {
          ...decision,
          decisionToken: 'backend-decision',
          password: credentials.password,
          ...session
        },
        { status: 423, headers: { 'Set-Cookie': 'unexpected=upstream' } }
      )
    );

    const response = await login();

    expect(response.status).toBe(423);
    expect(await response.json()).toEqual({
      ok: false,
      ...decision,
      message: expect.any(String)
    });
    expect(response.cookies.get('accountDecisionToken')).toMatchObject({
      value: 'backend-decision',
      httpOnly: true,
      maxAge: 600
    });
    expect(response.cookies.get('accessToken')?.value).toBe('');
    expect(response.cookies.get('refreshToken')?.value).toBe('');
    expect(response.cookies.get('unexpected')).toBeUndefined();
    expect(response.cookies.getAll()).toHaveLength(3);
  }
);

test.each([
  { failure: 'network', response: null },
  {
    failure: 'missing exp',
    response: Response.json({ ...session, refreshToken: sign({}, 'test') })
  },
  {
    failure: 'expired JWT',
    response: Response.json({
      ...session,
      refreshToken: sign({ exp: now / 1000 }, 'test')
    })
  },
  {
    failure: 'service unavailable',
    response: Response.json(session, { status: 503 })
  },
  {
    failure: 'BFF key rejected',
    response: Response.json({ code: 'BFF_REQUIRED' }, { status: 403 })
  },
  { failure: 'invalid JSON', response: new Response(credentials.password) },
  {
    failure: 'missing token',
    response: Response.json({ ...session, refreshToken: '' })
  },
  {
    failure: 'invalid cookie lifetime',
    response: Response.json({ ...session, acEx: -1 })
  },
  {
    failure: 'missing decision',
    response: Response.json({ pendingDeletion: true }, { status: 423 })
  }
])(
  'returns 503 without credentials or cookies on $failure',
  async ({ response: upstream }) => {
    const fetch = jest.spyOn(globalThis, 'fetch');
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    if (upstream) fetch.mockResolvedValue(upstream);
    else fetch.mockRejectedValue(new Error(credentials.password));

    const response = await login();

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      success: false,
      message: '로그인 서비스를 이용할 수 없습니다. 잠시 후 다시 시도해 주세요.'
    });
    expect(response.cookies.getAll()).toHaveLength(0);
    expect(log).not.toHaveBeenCalled();
  }
);
