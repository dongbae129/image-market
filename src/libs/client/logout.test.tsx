import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import axios, { AxiosError } from 'axios';
import { privateApi } from './axiosIntercepotr';
import type { ReactNode } from 'react';
import useLogout from './logout';

const mockRefresh = jest.fn();

jest.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: mockRefresh })
}));

beforeEach(() => {
  mockRefresh.mockClear();
});

test.each([true, false])(
  'logout finishes after an in-flight refresh (success %s) without replaying a write',
  async (success) => {
    const client = new QueryClient();
    const { result, unmount } = renderHook(() => useLogout(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      )
    });
    const events: string[] = [];
    let started!: () => void;
    let release!: () => void;
    const refreshing = new Promise<void>((resolve) => {
      started = resolve;
    });
    const response = new Promise<void>((resolve) => {
      release = resolve;
    });
    const post = jest.spyOn(axios, 'post').mockImplementation(async (url) => {
      if (url === '/api/auth/restore') {
        started();
        await response;
        events.push('restore response');
        if (!success) throw Error('offline');
      } else events.push(url);
      return { data: { success: true } };
    });
    const adapter = privateApi.defaults.adapter;
    privateApi.defaults.adapter = async (config) => {
      events.push('write');
      throw new AxiosError('Unauthorized', undefined, config, undefined, {
        status: 401,
        statusText: '',
        data: null,
        config,
        headers: {}
      });
    };
    try {
      const edit = privateApi.post('/edit').catch(() => undefined);
      await refreshing;
      await act(async () => {
        const pending = result.current();
        release();
        await Promise.all([pending, edit]);
      });
      expect(events).toEqual([
        'write',
        'restore response',
        '/api/auth/logout?type=local'
      ]);
    } finally {
      post.mockRestore();
      privateApi.defaults.adapter = adapter;
      unmount();
      client.clear();
    }
  }
);

test('clears the previous account and owner-only profile data on logout', async () => {
  const post = jest.spyOn(axios, 'post').mockResolvedValue({
    data: { success: true }
  });
  const client = new QueryClient();
  client.setQueryData(['userInfo'], { ok: true, user: { id: 17 } });
  client.setQueryData(['userInfo', '17'], {
    ok: true,
    user: { id: 17, email: 'owner@example.test' }
  });
  client.setQueryData(['userProducts', '17', 'owner'], { products: [] });
  client.setQueryData(['profileUploads', '17'], [{ id: 4 }]);
  client.setQueryData(['product', '4'], { product: { status: 'FAILED' } });
  client.setQueryData(['product-purchases'], { purchases: [] });
  client.setQueryData(['getProducts'], { products: [] });
  const { result, unmount } = renderHook(() => useLogout(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    )
  });

  try {
    await act(() => result.current());
    expect(client.getQueryData(['userInfo'])).toBeNull();
    expect(client.getQueryData(['userInfo', '17'])).toBeUndefined();
    expect(client.getQueryData(['profileUploads', '17'])).toBeUndefined();
    expect(client.getQueryData(['product', '4'])).toBeUndefined();
    expect(
      client.getQueryData(['userProducts', '17', 'owner'])
    ).toBeUndefined();
    expect(client.getQueryData(['product-purchases'])).toBeUndefined();
    expect(client.getQueryData(['getProducts'])).toEqual({ products: [] });
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  } finally {
    post.mockRestore();
    unmount();
    client.clear();
  }
});
