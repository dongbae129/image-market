import axios from 'axios';
import { sign, verify, JwtPayload } from 'jsonwebtoken';
import { cookies, headers } from 'next/headers';
import client from '@libs/server/client';
import {
  isCurrentSession,
  type SessionClaims
} from '@libs/server/sessionVersion';

export const authLinkCheck = async () => {
  const urlAccessToken = (await headers()).get('authorization');
  // const urlAccessToken = req.headers['authorization']?.split(' ')[1];
  if (urlAccessToken) {
    try {
      const tokenState = verify(
        urlAccessToken,
        process.env.ACCESS_TOKEN_SECRET
      ) as JwtPayload & SessionClaims & { id?: number; userId?: string };
      if (tokenState.purpose) return 'not verified accesstoken';
      const userId = Number(tokenState.userId ?? tokenState.id);
      if (!Number.isSafeInteger(userId) || userId <= 0) {
        return 'not verified accesstoken';
      }
      const user = await client.user.findUnique({
        where: { id: userId },
        select: {
          delete: true,
          deletionStatus: true,
          deletedAt: true,
          sessionVersion: true
        }
      });
      if (
        !user ||
        user.delete ||
        user.deletionStatus !== 'ACTIVE' ||
        user.deletedAt ||
        !isCurrentSession(tokenState, user.sessionVersion)
      ) {
        return 'account is not active';
      }
      return tokenState;
    } catch {
      return 'not verified accesstoken';
    }
  } else {
    return 'no have accesstoken';
  }
};
export interface checkAuthResponse {
  re: boolean;
  ac: boolean | null;
  checkError?: boolean;
  message?: string;
  err?: object;
  userId?: string;
  payload?: {
    id: number;
    type: number;
    iat: number;
    exp: number;
  };
}
type VerifyType =
  | { checkError: true; message: string; userId?: undefined }
  | { checkError: false; userId: string; sessionVersion: number };

export const checkAuth = async (): Promise<VerifyType> => {
  const headerToken = (await headers()).get('authorization')?.split(' ')[1];
  const token = headerToken || (await cookies()).get('accessToken')?.value;
  if (!token) return { checkError: true, message: 'no access token' };

  try {
    const decoded = verify(
      token,
      process.env.ACCESS_TOKEN_SECRET
    ) as JwtPayload & SessionClaims & { userId?: string };
    const accountId = Number(decoded.userId);
    const sessionVersion =
      decoded.sessionVersion === undefined ? 0 : decoded.sessionVersion;
    if (
      decoded.purpose !== undefined ||
      typeof decoded.exp !== 'number' ||
      !Number.isSafeInteger(accountId) ||
      accountId <= 0 ||
      typeof sessionVersion !== 'number' ||
      !Number.isSafeInteger(sessionVersion) ||
      sessionVersion < 0
    )
      return { checkError: true, message: 'invalid access token claims' };

    return { checkError: false, userId: String(accountId), sessionVersion };
  } catch {
    return { checkError: true, message: 'invalid or expired access token' };
  }
};
export const refreshToken = () => {
  return axios
    .post(
      '/api/refresh',
      {},
      {
        withCredentials: true
      }
    )
    .then((res) => res.data);
};
export const createAccessToken = (
  userId: string,
  type: number,
  sessionVersion = 0
) => {
  return sign(
    { userId, type, sessionVersion },
    process.env.ACCESS_TOKEN_SECRET,
    {
      expiresIn: '2m'
    }
  );
};

export const createRefreshToken = (id: number, type: number) =>
  sign({ id, type }, process.env.REFRESH_TOKEN_SECRET, { expiresIn: '20m' });

export const sendAccesToken = async (token: string) => {
  (await cookies()).set('accesToken', token, {
    // httpOnly: true,
    // maxAge: 60 * 10
    maxAge: 60 * 10 * 10
    // secure: true
  });
};
export const sendRefreshToken = async (token: string) => {
  (await cookies()).set('refreshToken', token, {
    httpOnly: true,
    maxAge: 60 * 60 * 24 * 7,
    path: '/',
    secure: true
  });
  // res.setHeader(
  //   'Set-Cookie',
  //   cookie.serialize('refreshToken', token, {
  //     httpOnly: true,
  //     maxAge: 60 * 60 * 24 * 7,
  //     path: '/',
  //     secure: true
  //   })
  // );
};
