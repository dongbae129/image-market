'use client';

import { useQuery } from '@tanstack/react-query';
import { privateApi } from '@libs/client/axiosIntercepotr';
import type { ProfileResponse } from './getUserInfo';
import { profileUserKey } from './profileQueries';

export function useProfileUser(id: string) {
  return useQuery({
    queryKey: profileUserKey(id),
    queryFn: async ({ signal }) => {
      const { data } = await privateApi.get<ProfileResponse>(
        `/api/user/${id}`,
        {
          signal
        }
      );
      return data;
    },
    staleTime: 30_000
  });
}
