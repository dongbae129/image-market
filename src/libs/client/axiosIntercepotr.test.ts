/** @jest-environment node */

import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios';
import { privateApi, type SessionRequestConfig } from './axiosIntercepotr';

const backgroundRequest: SessionRequestConfig = {
  redirectOnAuthFailure: false
};
const originalAdapter = privateApi.defaults.adapter;

const unauthorized = (config: InternalAxiosRequestConfig) =>
  new AxiosError(
    'Unauthorized',
    AxiosError.ERR_BAD_REQUEST,
    config,
    undefined,
    {
      status: 401,
      statusText: 'Unauthorized',
      headers: {},
      data: null,
      config
    }
  );

afterEach(() => {
  privateApi.defaults.adapter = originalAdapter;
  jest.restoreAllMocks();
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
  let refreshed = false;
  privateApi.defaults.adapter = async (config) => {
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
  expect(responses.map(({ data }) => data)).toEqual([
    '/api/user',
    '/api/product/17/download'
  ]);
});
