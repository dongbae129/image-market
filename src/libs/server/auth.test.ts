import { checkAuth, createAccessToken } from './auth';

let mockAuthorization: string | null;
let mockAccessToken: string | undefined;

jest.mock('next/headers', () => ({
  headers: async () => ({ get: () => mockAuthorization }),
  cookies: async () => ({
    get: (name: string) =>
      name === 'accessToken' && mockAccessToken
        ? { name, value: mockAccessToken }
        : undefined
  })
}));
jest.mock('@libs/server/client', () => ({}));

beforeEach(() => {
  jest.replaceProperty(process, 'env', {
    ...process.env,
    ACCESS_TOKEN_SECRET: 'auth-test-signing-key'
  });
  mockAuthorization = null;
  mockAccessToken = undefined;
});

afterEach(() => jest.restoreAllMocks());

test('accepts the bearer token from the asynchronous request headers', async () => {
  mockAuthorization = `Bearer ${createAccessToken('17', 0, 2)}`;
  mockAccessToken = 'invalid';

  await expect(checkAuth()).resolves.toEqual({
    checkError: false,
    userId: '17',
    sessionVersion: 2
  });
});

test('falls back to the asynchronous cookie store', async () => {
  mockAccessToken = createAccessToken('23', 0, 3);

  await expect(checkAuth()).resolves.toEqual({
    checkError: false,
    userId: '23',
    sessionVersion: 3
  });
});

test('reports a missing token for an anonymous request', async () => {
  await expect(checkAuth()).resolves.toEqual({
    checkError: true,
    message: 'no access token'
  });
});

test('rejects an expired access token', async () => {
  jest.useFakeTimers();
  try {
    mockAccessToken = createAccessToken('17', 0, 2);
    jest.advanceTimersByTime(121_000);
    await expect(checkAuth()).resolves.toMatchObject({ checkError: true });
  } finally {
    jest.useRealTimers();
  }
});

test('rejects invalid bearer credentials even with a valid cookie', async () => {
  mockAccessToken = createAccessToken('17', 0, 2);
  mockAuthorization = 'Bearer invalid';
  await expect(checkAuth()).resolves.toMatchObject({ checkError: true });
});
