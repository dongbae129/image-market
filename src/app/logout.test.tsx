import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import axios from 'axios';
import type { ReactNode } from 'react';
import useLogout from '@libs/client/logout';

const mockRefresh = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: mockRefresh })
}));

afterEach(() => jest.restoreAllMocks());

test.each([true, false])(
  'logout updates the cached session only on BFF success (%s)',
  async (success) => {
    const post = jest
      .spyOn(axios, 'post')
      .mockResolvedValue({ data: { success } });
    const client = new QueryClient();
    const account = { ok: true, user: { id: 7 } };
    client.setQueryData(['userInfo'], account);
    mockRefresh.mockClear();
    const { result } = renderHook(() => useLogout(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      )
    });
    await act(() => result.current());
    expect(post).toHaveBeenCalledWith(
      '/api/auth/logout?type=local',
      undefined,
      { timeout: 15_000 }
    );
    expect(client.getQueryData(['userInfo'])).toEqual(success ? null : account);
    expect(mockRefresh).toHaveBeenCalledTimes(success ? 1 : 0);
  }
);
