import axios, {
  AxiosError,
  AxiosRequestConfig,
  type AxiosResponse,
  InternalAxiosRequestConfig
} from 'axios';

export type SessionRequestConfig = AxiosRequestConfig & {
  redirectOnAuthFailure?: boolean;
};

type SessionInternalConfig = InternalAxiosRequestConfig & {
  redirectOnAuthFailure?: boolean;
  _retry?: boolean;
  _refreshGeneration?: number;
  _logoutGeneration?: number;
};

export const privateApi = axios.create({
  baseURL: process.env.NEXT_PUBLIC_API_URL || '',
  withCredentials: true
});

// Bound the time a stalled BFF request can hold the shared browser lock.
const authTimeout = 15_000;
let refreshRequest: Promise<void> | undefined;
let refreshGeneration = 0;
let logoutGeneration = 0;
let logoutRequest: Promise<AxiosResponse<{ success: boolean }>> | undefined;

// Concurrent tabs may refresh together, but logout must write its cookies last.
function withSessionLock<T>(mode: LockMode, run: () => Promise<T>): Promise<T> {
  if (typeof window !== 'undefined' && window.navigator?.locks)
    return window.navigator.locks.request(
      'image-market-session',
      { mode },
      run
    );
  return run();
}

export function requestLogout() {
  if (!logoutRequest) {
    logoutGeneration++;
    const pending = refreshRequest;
    logoutRequest = withSessionLock('exclusive', async () => {
      // Also order same-tab responses in browsers without Web Locks.
      await pending?.catch(() => undefined);
      return axios.post<{ success: boolean }>(
        '/api/auth/logout?type=local',
        undefined,
        { timeout: authTimeout }
      );
    }).finally(() => {
      logoutRequest = undefined;
    });
  }
  return logoutRequest;
}

privateApi.interceptors.request.use((config: SessionInternalConfig) => {
  config._refreshGeneration = refreshGeneration;
  config._logoutGeneration = logoutGeneration;
  return config;
});

privateApi.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const request = error.config as SessionInternalConfig | undefined;
    if (
      error.response?.status !== 401 ||
      !request ||
      request._retry ||
      logoutRequest ||
      request._logoutGeneration !== logoutGeneration
    )
      throw error;

    request._retry = true;
    if (request._refreshGeneration !== refreshGeneration)
      return privateApi(request);

    try {
      refreshRequest ??= withSessionLock('shared', async () => {
        const { data } = await axios.post(
          '/api/auth/restore',
          {},
          { timeout: authTimeout }
        );
        if (data?.success !== true) throw new Error('Invalid refresh response');
        refreshGeneration++;
      }).finally(() => {
        refreshRequest = undefined;
      });
      await refreshRequest;
    } catch (refreshError) {
      if (request._logoutGeneration !== logoutGeneration) throw refreshError;
      const status = axios.isAxiosError(refreshError)
        ? refreshError.response?.status
        : undefined;
      if (
        (status === 401 || status === 423) &&
        request.redirectOnAuthFailure !== false &&
        typeof window !== 'undefined'
      ) {
        // Leave the old account's in-memory page and query state behind.
        window.location.assign('/signin');
      }
      throw refreshError;
    }

    if (request._logoutGeneration !== logoutGeneration) throw error;
    return privateApi(request);
  }
);
