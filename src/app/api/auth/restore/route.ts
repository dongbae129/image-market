import { clearAuthCookies, writeAuthCookies } from '@app/api/_lib/authCookies';
import { NextRequest, NextResponse } from 'next/server';
import { verify } from 'jsonwebtoken';
import client from '@libs/server/client';
import { rotateSessionByIssuer } from '@app/api/_lib/expressSession';
import {
  isCurrentSession,
  type RefreshClaims
} from '@libs/server/sessionVersion';

export async function POST(request: NextRequest) {
  const refreshToken = request.cookies.get('refreshToken')?.value;
  if (!refreshToken)
    return NextResponse.json({ error: '토큰이 없습니다.' }, { status: 401 });

  try {
    const decoded = verify(
      refreshToken,
      process.env.REFRESH_TOKEN_SECRET
    ) as RefreshClaims;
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
      return clearAuthCookies(
        NextResponse.json(
          { error: '계정이 탈퇴 신청 또는 완료 상태입니다.' },
          { status: 423 }
        )
      );
    }
    if (!isCurrentSession(decoded, user.sessionVersion))
      throw new Error('Session version is no longer current');

    const result = await rotateSessionByIssuer(
      refreshToken,
      decoded,
      id,
      user.sessionVersion,
      request.nextUrl.origin,
      'express'
    );
    if (result.status === 'duplicate' || result.status === 'unavailable')
      return NextResponse.json(
        { success: false, code: result.status },
        { status: result.status === 'duplicate' ? 409 : 503 }
      );
    if (result.status !== 'rotated')
      throw new Error('Refresh session is invalid');

    const { tokens } = result;
    const response = NextResponse.json({ success: true });
    writeAuthCookies(response.cookies, tokens.accessToken, tokens.refreshToken);
    return response;
  } catch {
    return clearAuthCookies(
      NextResponse.json(
        { error: '유효하지 않은 재발급 토큰입니다.' },
        { status: 401 }
      )
    );
  }
}
