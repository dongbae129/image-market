import { cookies } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';
import { revokeRefreshFamily } from '@app/api/_lib/tokenService';
import { verify, type JwtPayload } from 'jsonwebtoken';

export async function POST(req: NextRequest) {
  const searchParams = req.nextUrl.searchParams;
  const typeQuery = searchParams.get('type');
  const cookieStore = await cookies();
  const refreshToken = cookieStore.get('refreshToken')?.value;

  if (refreshToken) {
    try {
      const claims = verify(refreshToken, process.env.REFRESH_TOKEN_SECRET, {
        ignoreExpiration: true
      }) as JwtPayload & { refreshIssuer?: string; familyId?: string };
      if (typeof claims.familyId === 'string')
        revokeRefreshFamily(claims.familyId);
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
      console.error(
        'Session logout failed:',
        (error as { code?: string })?.code
      );
    }
  }

  cookieStore.delete('accessToken');
  cookieStore.delete('refreshToken');
  return NextResponse.json({
    success: true
  });
}
