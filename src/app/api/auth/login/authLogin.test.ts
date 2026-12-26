/** @jest-environment node */

import { cookies } from 'next/headers';
import { NextRequest } from 'next/server';
import { POST } from './route';

jest.mock('next/headers', () => ({ cookies: jest.fn() }));

const loginOrigin = 'http://localhost:3100';
const credentials = { userId: 'test-account', password: 'test-password' };
const cookieStore = { set: jest.fn() };
const originalEnv = process.env;
const session = {
  accessToken: 'backend-access',
  refreshToken: 'backend-refresh',
  acEx: 120,
  reEx: 1200
};

beforeEach(() => {
  process.env = {
    ...originalEnv,
    EXPRESS_BACKEND_URL: loginOrigin,
    AUTH_BFF_SECRET: 'test-bff-secret'
  };
  jest
    .mocked(cookies)
    .mockResolvedValue(
      cookieStore as unknown as Awaited<ReturnType<typeof cookies>>
    );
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
    expect(cookieStore.set.mock.calls).toEqual([
      [
        'accessToken',
        session.accessToken,
        expect.objectContaining({ httpOnly: true, maxAge: 120 })
      ],
      [
        'refreshToken',
        session.refreshToken,
        expect.objectContaining({ httpOnly: true, maxAge: 1200 })
      ]
    ]);
  }
);

test.each(['{', 'null', '{"userId":"sample","password":3}'])(
  'rejects invalid input %s before sending credentials',
  async (body) => {
    const fetch = jest.spyOn(globalThis, 'fetch');
    expect((await login(body)).status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
    expect(cookieStore.set).not.toHaveBeenCalled();
  }
);

test.each(['EXPRESS_BACKEND_URL', 'AUTH_BFF_SECRET'])(
  'requires server configuration %s',
  async (key) => {
    delete process.env[key];
    const fetch = jest.spyOn(globalThis, 'fetch');
    expect((await login()).status).toBe(503);
    expect(fetch).not.toHaveBeenCalled();
    expect(cookieStore.set).not.toHaveBeenCalled();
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
    expect(cookieStore.set).not.toHaveBeenCalled();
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
    expect(cookieStore.set).not.toHaveBeenCalled();
  }
);

test.each([
  { failure: 'network', response: null },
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
    expect(cookieStore.set).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  }
);
