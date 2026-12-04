import axios, {
  AxiosError,
  AxiosRequestConfig,
  InternalAxiosRequestConfig
} from 'axios';

export type SessionRequestConfig = AxiosRequestConfig & {
  redirectOnAuthFailure?: boolean;
};

type SessionInternalConfig = InternalAxiosRequestConfig & {
  redirectOnAuthFailure?: boolean;
  _retry?: boolean;
  _startTime?: number;
};

export const privateApi = axios.create({
  baseURL: process.env.NEXT_PUBLIC_API_URL || '',
  withCredentials: true
});

let refreshRequest: Promise<void> | undefined;
let lastRefreshTime = 0;

privateApi.interceptors.request.use((config: SessionInternalConfig) => {
  config._startTime = Date.now();
  return config;
});

privateApi.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const request = error.config as SessionInternalConfig | undefined;
    if (error.response?.status !== 401 || !request || request._retry)
      throw error;

    request._retry = true;
    if (request._startTime && request._startTime < lastRefreshTime)
      return privateApi(request);

    try {
      refreshRequest ??= axios
        .post(
          '/api/auth/restore',
          {},
          {
            baseURL: privateApi.defaults.baseURL,
            withCredentials: true
          }
        )
        .then(() => {
          lastRefreshTime = Date.now();
        })
        .finally(() => {
          refreshRequest = undefined;
        });
      await refreshRequest;
    } catch (refreshError) {
      if (
        request.redirectOnAuthFailure !== false &&
        typeof window !== 'undefined'
      )
        window.location.href = '/signin';
      throw refreshError;
    }

    return privateApi(request);
  }
);
