/** @jest-environment node */

import { sign } from 'jsonwebtoken';
import { NextRequest, type NextResponse } from 'next/server';
import { proxy } from '../../../proxy';
import { POST as restore } from './restore/route';
import { POST as logout } from './logout/route';

jest.mock('@libs/server/client', () => ({
  user: {
    findUnique: async () => ({ deletionStatus: 'ACTIVE', sessionVersion: 0 })
  }
}));
jest.mock('uuid', () => ({ v4: jest.fn() }));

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
function request(path: string) {
  return new NextRequest('https://front.example.test' + path, {
    headers: { cookie: 'refreshToken=' + token }
  });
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
