import { cookies } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';
import { verify, type JwtPayload } from 'jsonwebtoken';
import client from '@libs/server/client';
import { rotateSessionByIssuer } from '@app/api/_lib/expressSession';
import { setAuthCookies } from '@app/api/_lib/authCookies';
import {
  isCurrentSession,
  type SessionClaims
} from '@libs/server/sessionVersion';

export async function POST(request: NextRequest) {
  const cookieStore = await cookies();
  const refreshToken = cookieStore.get('refreshToken')?.value;
  if (!refreshToken)
    return NextResponse.json({ error: '토큰이 없습니다.' }, { status: 401 });

  try {
    const decoded = verify(
      refreshToken,
      process.env.REFRESH_TOKEN_SECRET
    ) as JwtPayload &
      SessionClaims & {
        userId?: string;
        id?: number;
        familyId?: string;
        jti?: string;
      };
    const id = Number(decoded.userId ?? decoded.id);
    const user =
      Number.isSafeInteger(id) && id > 0
        ? await client.user.findUnique({
            where: { id },
            select: {
              delete: true,
              deletionStatus: true,
              deletedAt: true,
              sessionVersion: true
            }
          })
        : null;
    if (
      !user ||
      user.delete ||
      user.deletionStatus !== 'ACTIVE' ||
      user.deletedAt
    ) {
      cookieStore.delete('accessToken');
      cookieStore.delete('refreshToken');
      return NextResponse.json(
        { error: '계정이 탈퇴 신청 또는 완료 상태입니다.' },
        { status: 423 }
      );
    }
    if (!isCurrentSession(decoded, user.sessionVersion))
      throw new Error('Session version is no longer current');

    const tokens = await rotateSessionByIssuer(
      refreshToken,
      decoded,
      id,
      user.sessionVersion,
      request.nextUrl.origin,
      'express'
    );
    if (!tokens) throw new Error('Refresh session is invalid');

    await setAuthCookies(tokens.accessToken, tokens.refreshToken);
    return NextResponse.json({ success: true });
  } catch {
    cookieStore.delete('accessToken');
    cookieStore.delete('refreshToken');
    return NextResponse.json(
      { error: '유효하지 않은 재발급 토큰입니다.' },
      { status: 401 }
    );
  }
}
