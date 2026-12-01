import { DELETION_LOGIN_CHALLENGE_MINUTES } from '@libs/server/userDeletion';
import { NextRequest, NextResponse } from 'next/server';

export const DELETION_DECISION_COOKIE = 'accountDecisionToken';

export const setDeletionDecisionCookie = (
  response: NextResponse,
  token: string
) => {
  response.cookies.delete('accessToken');
  response.cookies.delete('refreshToken');
  response.cookies.set(DELETION_DECISION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: DELETION_LOGIN_CHALLENGE_MINUTES * 60
  });
  return response;
};

export const clearDeletionDecisionCookie = (response: NextResponse) => {
  response.cookies.delete(DELETION_DECISION_COOKIE);
  return response;
};

export const readDeletionDecisionCookie = (request: NextRequest) =>
  request.cookies.get(DELETION_DECISION_COOKIE)?.value;

export const isSameOriginRequest = (request: NextRequest) => {
  const origin = request.headers.get('origin');
  return Boolean(origin && origin === request.nextUrl.origin);
};
