/** @jest-environment node */
import { NextRequest } from 'next/server';
import axios from 'axios';
import client from '@libs/server/client';
import { setAuthCookies } from '@app/api/_lib/authCookies';
import { POST } from './route';

jest.mock('@libs/server/client', () => ({
  socialUser: { findUnique: jest.fn() },
  userDeletionJob: { findFirst: async () => null },
  user: {
    findUnique: async () => null,
    updateMany: jest.fn(),
    create: async () => ({ id: 7, sessionVersion: 0 })
  }
}));
jest.mock('@app/api/_lib/tokenService', () => ({
  generateAndSaveTokens: () => ({
    accessToken: 'access',
    refreshToken: 'refresh'
  })
}));
jest.mock('@app/api/_lib/authCookies', () => ({ setAuthCookies: jest.fn() }));

afterEach(() => jest.restoreAllMocks());

test.each([true, false])(
  'Kakao login sets cookies and returns only success (existing %s)',
  async (existing) => {
    jest
      .spyOn(axios, 'post')
      .mockResolvedValue({ data: { access_token: 'provider' } });
    jest.spyOn(axios, 'get').mockResolvedValue({
      data: { id: 123, kakao_account: { email: 'test@example.test' } }
    });
    const user = {
      id: 7,
      sessionVersion: 0,
      deletionStatus: 'ACTIVE',
      delete: false,
      deletedAt: null
    };
    jest
      .mocked(client.socialUser.findUnique)
      .mockResolvedValue(existing ? ({ user } as never) : null);
    const response = await POST(
      new NextRequest('http://localhost/api/oauth/kakao?code=test', {
        method: 'POST'
      })
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(setAuthCookies).toHaveBeenCalledWith('access', 'refresh');
  }
);
