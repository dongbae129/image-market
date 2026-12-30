/** @jest-environment node */

import bcrypt from 'bcrypt';
import { sign, verify, type JwtPayload } from 'jsonwebtoken';
import { NextRequest } from 'next/server';
import { rotateSessionByIssuer } from '@app/api/_lib/expressSession';
import { sessionStore } from '@app/api/_lib/sessionStore';
import { findLocalLoginAccount } from '@libs/server/sessionVersion';
import { readDeletionLoginChallenge } from '@libs/server/userDeletion';
import { POST } from './route';

jest.mock('@libs/server/sessionVersion', () => ({
  findLocalLoginAccount: jest.fn()
}));
jest.mock('uuid', () => ({
  v4: () => jest.requireActual('node:crypto').randomUUID()
}));

const loginOrigin = 'http://localhost:3100';
const expressOrigin = 'http://localhost:3101';
const accessSecret = 'test-access-secret';
const refreshSecret = 'test-refresh-secret';
const credentials = { userId: 'test-account', password: 'test-password' };
const now = Date.parse('2026-06-01T00:00:00.000Z');
const requestedAt = new Date(now - 60_000);
const bffSecret = 'test-bff-secret';
const originalEnv = process.env;
const lookupAccount = jest.mocked(findLocalLoginAccount);
let passwordHash: string;

beforeAll(async () => {
  passwordHash = await bcrypt.hash(credentials.password, 4);
});

beforeEach(() => {
  process.env = {
    ...originalEnv,
    AUTH_BFF_SECRET: bffSecret,
    ACCESS_TOKEN_SECRET: accessSecret,
    REFRESH_TOKEN_SECRET: refreshSecret
  };
  delete process.env.EXPRESS_BACKEND_URL;
  jest.spyOn(Date, 'now').mockReturnValue(now);
  jest.spyOn(sessionStore, 'create');
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.resetAllMocks();
  process.env = originalEnv;
});

const activeUser = {
  id: 42,
  deletionStatus: 'ACTIVE',
  delete: false,
  deletedAt: null,
  deletionRequestedAt: null,
  deletionScheduledAt: null,
  sessionVersion: 2
};

function mockLocalAccount(user: Record<string, unknown> = {}) {
  lookupAccount.mockResolvedValue({
    userId: activeUser.id,
    password: passwordHash,
    user: { ...activeUser, ...user }
  } as NonNullable<Awaited<ReturnType<typeof findLocalLoginAccount>>>);
}

function login(
  body = JSON.stringify(credentials),
  authorization = `Bearer ${bffSecret}`
) {
  return POST(
    new NextRequest(`${loginOrigin}/api/authlogin`, {
      method: 'POST',
      headers: authorization ? { authorization } : {},
      body
    })
  );
}

test.each(['', 'Bearer test-bff-wrong!'])(
  'rejects direct calls before database access',
  async (authorization) => {
    const response = await login(JSON.stringify(credentials), authorization);
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ code: 'BFF_REQUIRED' });
    expect(lookupAccount).not.toHaveBeenCalled();
  }
);

test('fails closed without a configured BFF secret', async () => {
  delete process.env.AUTH_BFF_SECRET;
  expect((await login()).status).toBe(503);
  expect(lookupAccount).not.toHaveBeenCalled();
});

test('validates input from the BFF before looking up an account', async () => {
  expect((await login('null')).status).toBe(400);
  expect(lookupAccount).not.toHaveBeenCalled();
});

test('checks credentials once and issues a single app session without setting cookies', async () => {
  const compare = jest.spyOn(bcrypt, 'compare');
  mockLocalAccount();

  const response = await login();

  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(response.headers.has('set-cookie')).toBe(false);
  const session = await response.json();
  expect(session).toEqual({
    accessToken: expect.any(String),
    refreshToken: expect.any(String),
    acEx: 900,
    reEx: 1209600
  });
  expect(lookupAccount).toHaveBeenCalledTimes(1);
  expect(lookupAccount).toHaveBeenCalledWith(credentials.userId);
  expect(compare).toHaveBeenCalledTimes(1);
  expect(sessionStore.create).toHaveBeenCalledTimes(1);
  expect(verify(session.accessToken, accessSecret)).toMatchObject({
    userId: '42',
    sessionVersion: 2,
    exp: now / 1000 + session.acEx
  });
  const claims = verify(session.refreshToken, refreshSecret) as JwtPayload;
  expect(claims).toMatchObject({
    userId: '42',
    sessionVersion: 2,
    refreshIssuer: 'app',
    exp: now / 1000 + session.reEx
  });
  expect(
    await sessionStore.check({
      userId: '42',
      sessionVersion: 2,
      familyId: claims.familyId,
      jti: claims.jti!,
      exp: claims.exp!
    })
  ).toBe('active');
});

test.each(['ACTIVE', 'PENDING', 'DELETED'])(
  'hides %s account status on password mismatch',
  async (deletionStatus) => {
    lookupAccount.mockResolvedValueOnce(null);
    const unknown = await login();
    mockLocalAccount({ deletionStatus, deletionRequestedAt: requestedAt });
    const wrong = await login(
      JSON.stringify({ ...credentials, password: 'wrong' })
    );
    expect(unknown.status).toBe(401);
    expect(wrong.status).toBe(401);
    expect(await wrong.json()).toEqual(await unknown.json());
    expect(sessionStore.create).not.toHaveBeenCalled();
  }
);

test('reports a deleted account after a successful password check', async () => {
  mockLocalAccount({ deletionStatus: 'DELETED', deletedAt: requestedAt });
  const response = await login();
  expect(response.status).toBe(403);
  expect(await response.json()).toEqual({ code: 'ACCOUNT_DELETED' });
  expect(sessionStore.create).not.toHaveBeenCalled();
});

test.each([false, true])(
  'issues a decision challenge only (grace period expired: %s)',
  async (deletionExpired) => {
    const deletionScheduledAt = new Date(
      now + (deletionExpired ? -1000 : 1000)
    );
    mockLocalAccount({
      deletionStatus: 'PENDING',
      deletionRequestedAt: requestedAt,
      deletionScheduledAt
    });
    const compare = jest.spyOn(bcrypt, 'compare');
    const response = await login();
    expect(response.status).toBe(423);
    expect(response.headers.has('set-cookie')).toBe(false);
    const decision = await response.json();
    expect(decision).toEqual({
      pendingDeletion: true,
      deletionRequestedAt: requestedAt.toISOString(),
      deletionScheduledAt: deletionScheduledAt.toISOString(),
      deletionExpired,
      decisionToken: expect.any(String)
    });
    expect(readDeletionLoginChallenge(decision.decisionToken)).toEqual({
      userId: 42,
      deletionRequestedAt: requestedAt
    });
    expect(compare).toHaveBeenCalledTimes(1);
    expect(sessionStore.create).not.toHaveBeenCalled();
  }
);

test('keeps backend error details private', async () => {
  lookupAccount.mockRejectedValue(new Error(credentials.password));
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  const response = await login();
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({ code: 'UNAVAILABLE' });
  expect(log).not.toHaveBeenCalled();
});

test('does not return tokens when saving the session fails', async () => {
  mockLocalAccount();
  jest.mocked(sessionStore.create).mockRejectedValueOnce(new Error('offline'));
  const response = await login();
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({ code: 'UNAVAILABLE' });
});

test.each(['app', 'express'])(
  'rotates previously issued %s refresh cookies in the local family',
  async (issuer) => {
    const fetch = jest.spyOn(globalThis, 'fetch');
    const claims = {
      userId: '42',
      sessionVersion: 2,
      exp: now / 1000 + 100,
      familyId: 'local-family-' + issuer,
      jti: 'previous-jti',
      refreshIssuer: issuer
    };
    await sessionStore.create(claims);

    const result = await rotateSessionByIssuer(
      'previous-token',
      claims,
      42,
      2,
      loginOrigin,
      'express'
    );

    if (result.status !== 'rotated') throw new Error(result.status);
    expect(await sessionStore.check(claims)).toBe('duplicate');
    expect(verify(result.tokens.refreshToken, refreshSecret)).toMatchObject({
      userId: '42',
      sessionVersion: 2,
      familyId: claims.familyId,
      refreshIssuer: 'app'
    });
    await sessionStore.revoke(claims.familyId);
    expect(
      await rotateSessionByIssuer(
        'previous-token',
        claims,
        42,
        2,
        loginOrigin,
        'express'
      )
    ).toEqual({ status: 'revoked' });
    expect(fetch).not.toHaveBeenCalled();
  }
);

test('continues rotating an existing external refresh cookie with Express', async () => {
  process.env.EXPRESS_BACKEND_URL = expressOrigin;
  const upstream = {
    accessToken: sign({ id: 42 }, accessSecret, { expiresIn: 120 }),
    refreshToken: sign(
      { id: 42, familyId: 'external-family', jti: 'external-refresh' },
      refreshSecret,
      { expiresIn: 1200 }
    )
  };
  const fetch = jest.spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json({
      accessToken: upstream.accessToken,
      newRefreshToken: upstream.refreshToken
    })
  );

  const result = await rotateSessionByIssuer(
    'previous-token',
    {
      refreshIssuer: 'express',
      familyId: 'external-family',
      jti: 'old',
      exp: now / 1000 + 100
    },
    42,
    2,
    loginOrigin,
    'express'
  );

  expect(fetch).toHaveBeenCalledWith(
    new URL('/api/user/restore', expressOrigin),
    expect.objectContaining({
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + bffSecret
      },
      redirect: 'error',
      body: '{"refreshToken":"previous-token"}'
    })
  );
  if (result.status !== 'rotated') throw new Error(result.status);
  expect(verify(result.tokens.refreshToken, refreshSecret)).toMatchObject({
    userId: '42',
    sessionVersion: 2,
    familyId: 'external-family',
    jti: 'external-refresh',
    exp: now / 1000 + 1200,
    refreshIssuer: 'express'
  });
});
