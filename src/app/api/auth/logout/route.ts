import { clearAuthCookies } from '@app/api/_lib/authCookies';
import { NextRequest, NextResponse } from 'next/server';
import { revokeRefreshFamily } from '@app/api/_lib/tokenService';
import { TokenExpiredError, verify, type JwtPayload } from 'jsonwebtoken';

export async function POST(req: NextRequest) {
  const searchParams = req.nextUrl.searchParams;
  const typeQuery = searchParams.get('type');
  const refreshToken = req.cookies.get('refreshToken')?.value;

  if (refreshToken) {
    try {
      const claims = verify(
        refreshToken,
        process.env.REFRESH_TOKEN_SECRET
      ) as JwtPayload & { refreshIssuer?: string; familyId?: string };
      if (typeof claims.familyId === 'string')
        await revokeRefreshFamily(claims.familyId);
      if (claims.refreshIssuer !== 'app')
        await fetch(
          `${process.env.EXPRESS_BACKEND_URL}/api/authlogout?type=${typeQuery || ''}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ refreshToken })
          }
        );
    } catch (error) {
      if (!(error instanceof TokenExpiredError))
        console.error(
          'Session logout failed:',
          (error as { code?: string })?.code
        );
    }
  }

  return clearAuthCookies(
    NextResponse.json({
      success: true
    })
  );
}
