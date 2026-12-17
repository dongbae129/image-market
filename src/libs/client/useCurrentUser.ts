'use client';

import axios from 'axios';
import { useQuery } from '@tanstack/react-query';
import type { User } from '@prisma/client';
import { privateApi, type SessionRequestConfig } from './axiosIntercepotr';

type CurrentUserResponse = {
  ok: boolean;
  canModerate?: boolean;
  user?: Pick<User, 'id' | 'name' | 'image' | 'email' | 'coin' | 'bonusCoupon'>;
};

const backgroundRequest: SessionRequestConfig = {
  redirectOnAuthFailure: false
};

export const useCurrentUser = (enabled = true) =>
  useQuery({
    queryKey: ['userInfo'],
    queryFn: async () => {
      try {
        const { data } = await privateApi.get<CurrentUserResponse>(
          '/api/user',
          backgroundRequest
        );
        return data;
      } catch (error) {
        if (
          axios.isAxiosError(error) &&
          [401, 403, 423].includes(error.response?.status ?? 0)
        )
          return null;
        throw error;
      }
    },
    staleTime: 30_000,
    enabled
  });
