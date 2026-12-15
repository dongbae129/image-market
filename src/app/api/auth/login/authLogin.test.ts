/** @jest-environment node */

import bcrypt from 'bcrypt';
import { cookies } from 'next/headers';
import { NextRequest } from 'next/server';
import { findLocalLoginAccount } from '@libs/server/sessionVersion';
import { bindExpressTokens } from '@app/api/_lib/expressSession';
import { POST } from './route';

jest.mock('next/headers', () => ({ cookies: jest.fn() }));
jest.mock('@libs/server/sessionVersion', () => ({
  findLocalLoginAccount: jest.fn()
}));
jest.mock('@app/api/_lib/expressSession', () => ({
  bindExpressTokens: jest.fn()
}));

const cookieStore = { set: jest.fn() };
const loginOrigin = 'http://localhost:3100';
const originalExpressUrl = process.env.EXPRESS_BACKEND_URL;

afterEach(() => {
  jest.restoreAllMocks();
  jest.resetAllMocks();
  if (originalExpressUrl === undefined) delete process.env.EXPRESS_BACKEND_URL;
  else process.env.EXPRESS_BACKEND_URL = originalExpressUrl;
});

test('awaits the cookie store and returns an authenticated session after login', async () => {
  const password = 'local-test-password';
  process.env.EXPRESS_BACKEND_URL = 'http://localhost:3101';
  jest.mocked(findLocalLoginAccount).mockResolvedValue({
    userId: 42,
    password: await bcrypt.hash(password, 4),
    user: {
      deletionStatus: 'ACTIVE',
      delete: false,
      deletedAt: null,
      deletionRequestedAt: null,
      deletionScheduledAt: null,
      sessionVersion: 2
    }
  } as NonNullable<Awaited<ReturnType<typeof findLocalLoginAccount>>>);
  jest
    .mocked(cookies)
    .mockResolvedValue(
      cookieStore as unknown as Awaited<ReturnType<typeof cookies>>
    );
  const upstream = {
    accessToken: 'upstream-access',
    refreshToken: 'upstream-refresh',
    acEx: 120,
    reEx: 1200
  };
  const fetch = jest
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(Response.json(upstream));
  jest.mocked(bindExpressTokens).mockReturnValue({
    accessToken: 'app-access',
    refreshToken: 'app-refresh'
  });

  const response = await POST(
    new NextRequest(`${loginOrigin}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ userId: 'local-test-account', password })
    })
  );

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ success: true });
  expect(fetch).toHaveBeenCalledWith(
    'http://localhost:3101/api/authlogin',
    expect.objectContaining({ method: 'POST' })
  );
  expect(bindExpressTokens).toHaveBeenCalledWith(upstream, 42, 2);
  expect(cookieStore.set).toHaveBeenCalledWith('accessToken', 'app-access', {
    httpOnly: true,
    path: '/',
    maxAge: 120
  });
  expect(cookieStore.set).toHaveBeenCalledWith('refreshToken', 'app-refresh', {
    httpOnly: true,
    path: '/',
    maxAge: 1200
  });
});
