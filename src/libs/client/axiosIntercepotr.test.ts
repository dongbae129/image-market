/** @jest-environment node */

import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios';
import { privateApi, type SessionRequestConfig } from './axiosIntercepotr';

const backgroundRequest: SessionRequestConfig = {
  redirectOnAuthFailure: false
};
const originalBase = privateApi.defaults.baseURL;
const originalAdapter = privateApi.defaults.adapter;

const unauthorized = (config: InternalAxiosRequestConfig, status = 401) =>
  new AxiosError(
    'Unauthorized',
    AxiosError.ERR_BAD_REQUEST,
    config,
    undefined,
    {
      status,
      statusText: 'Unauthorized',
      headers: {},
      data: null,
      config
    }
  );

const assign = jest.fn();
beforeEach(() => {
  assign.mockClear();
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { location: { assign, href: '/profile' } }
  });
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, 'window');
  privateApi.defaults.baseURL = originalBase;
  privateApi.defaults.adapter = originalAdapter;
  jest.restoreAllMocks();
});

test.each([403, 404])(
  'does not attempt recovery for a service %i',
  async (status) => {
    privateApi.defaults.adapter = async (config) => {
      throw unauthorized(config, status);
    };
    const refresh = jest.spyOn(axios, 'post');
    await expect(privateApi.get('/private')).rejects.toMatchObject({
      response: { status }
    });
    expect(refresh).not.toHaveBeenCalled();
    expect(window.location.href).toBe('/profile');
    expect(assign).not.toHaveBeenCalled();
  }
);

test.each([401, 423])(
  'only foreground requests redirect on a confirmed refresh %i',
  async (status) => {
    privateApi.defaults.adapter = async (config) => {
      throw unauthorized(config);
    };
    const failure = new AxiosError(
      'session ended',
      undefined,
      undefined,
      undefined,
      {
        status,
        data: { success: false },
        statusText: '',
        headers: {},
        config: {} as InternalAxiosRequestConfig
      }
    );
    jest.spyOn(axios, 'post').mockRejectedValue(failure);
    await expect(privateApi.get('/private', backgroundRequest)).rejects.toBe(
      failure
    );
    expect(assign).not.toHaveBeenCalled();
    expect(window.location.href).toBe('/profile');
    await expect(privateApi.get('/private')).rejects.toBe(failure);
    expect(assign).toHaveBeenCalledWith('/signin');
  }
);

test.each([409, 503, undefined])(
  'refresh %s leaves the page intact and the next operation can recover',
  async (status) => {
    let valid = false;
    privateApi.defaults.adapter = async (config) => {
      if (!valid) throw unauthorized(config);
      return {
        status: 200,
        statusText: 'OK',
        config,
        data: 'saved',
        headers: {}
      };
    };
    const failure = status
      ? unauthorized({} as InternalAxiosRequestConfig, status)
      : new Error('offline');
    jest
      .spyOn(axios, 'post')
      .mockRejectedValueOnce(failure)
      .mockImplementationOnce(async () => {
        valid = true;
        return { data: { success: true } };
      });
    await expect(privateApi.post('/edit')).rejects.toBe(failure);
    expect(assign).not.toHaveBeenCalled();
    expect(window.location.href).toBe('/profile');
    await expect(privateApi.post('/edit')).resolves.toMatchObject({
      data: 'saved'
    });
  }
);

test('a second 401 stops after a single replay even for a write', async () => {
  const attempts: unknown[] = [];
  privateApi.defaults.adapter = async (config) => {
    attempts.push(config.data);
    throw unauthorized(config);
  };
  const refresh = jest
    .spyOn(axios, 'post')
    .mockResolvedValue({ data: { success: true } });
  await expect(
    privateApi.post('/edit', { title: 'new' })
  ).rejects.toMatchObject({ response: { status: 401 } });
  expect(attempts).toEqual(['{"title":"new"}', '{"title":"new"}']);
  expect(refresh).toHaveBeenCalledTimes(1);
});

test('an unexpected successful response cannot authorize replay of a write', async () => {
  let attempts = 0;
  privateApi.defaults.adapter = async (config) => {
    attempts++;
    throw unauthorized(config);
  };
  jest.spyOn(axios, 'post').mockResolvedValue({ data: '<html>offline</html>' });
  await expect(privateApi.post('/edit')).rejects.toThrow();
  expect(attempts).toBe(1);
  expect(assign).not.toHaveBeenCalled();
});

test('a delayed 401 from the same millisecond reuses a completed refresh', async () => {
  jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 10_000);
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => {
    release = resolve;
  });
  const seen = new Set();
  privateApi.defaults.adapter = async (config) => {
    if (!seen.has(config.url)) {
      seen.add(config.url);
      if (config.url === '/slow') await waiting;
      throw unauthorized(config);
    }
    return { status: 200, statusText: 'OK', config, data: 'done', headers: {} };
  };
  const refresh = jest
    .spyOn(axios, 'post')
    .mockResolvedValue({ data: { success: true } });
  const slow = privateApi.get('/slow');
  await privateApi.get('/quick');
  release();
  await slow;
  expect(refresh).toHaveBeenCalledTimes(1);
});

test('releases both requests when one shared session refresh fails', async () => {
  privateApi.defaults.adapter = async (config) => {
    throw unauthorized(config);
  };
  const expired = new Error('session expired');
  const refresh = jest.spyOn(axios, 'post').mockRejectedValue(expired);

  const results = await Promise.allSettled([
    privateApi.get('/api/user', backgroundRequest),
    privateApi.get('/api/product/17/download')
  ]);

  expect(refresh).toHaveBeenCalledTimes(1);
  expect(results).toEqual([
    { status: 'rejected', reason: expired },
    { status: 'rejected', reason: expired }
  ]);
});

test('replays both requests after a single successful refresh', async () => {
  privateApi.defaults.baseURL = 'https://service.example.test';
  const targets: string[] = [];
  let refreshed = false;
  privateApi.defaults.adapter = async (config) => {
    targets.push(privateApi.getUri(config));
    if (!refreshed) throw unauthorized(config);
    return {
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
      data: config.url
    };
  };
  const refresh = jest.spyOn(axios, 'post').mockImplementation(async () => {
    refreshed = true;
    return { data: { success: true } };
  });

  const responses = await Promise.all([
    privateApi.get('/api/user', backgroundRequest),
    privateApi.get('/api/product/17/download')
  ]);

  expect(refresh).toHaveBeenCalledTimes(1);
  expect(refresh).toHaveBeenCalledWith(
    '/api/auth/restore',
    {},
    { timeout: 15_000 }
  );
  expect(targets).toEqual([
    'https://service.example.test/api/user',
    'https://service.example.test/api/product/17/download',
    'https://service.example.test/api/user',
    'https://service.example.test/api/product/17/download'
  ]);
  expect(responses.map(({ data }) => data)).toEqual([
    '/api/user',
    '/api/product/17/download'
  ]);
});
