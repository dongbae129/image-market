import { TokenExpiredError, verify } from 'jsonwebtoken';
import { NextRequest, NextResponse } from 'next/server';
import { revokeRefreshFamily } from '@app/api/_lib/tokenService';
type RefershTokenProps = {
  userId: string;
  familyId: string;
  jti: string;
};
export const POST = async (req: NextRequest) => {
  const pa = req.nextUrl.searchParams;
  const typeQuery = pa.get('type');
  try {
    if (typeQuery === 'local') {
      const body = await req.json();
      const refreshToken = body.refreshToken;

      if (refreshToken) {
        const decoded = verify(
          refreshToken,
          process.env.REFRESH_TOKEN_SECRET
        ) as RefershTokenProps;
        if (decoded && decoded.familyId) {
          await revokeRefreshFamily(decoded.familyId);
        }
      }
    } else if (typeQuery === 'kakao') {
      return NextResponse.json({
        success: true,
        message: 'not yet kakao logout'
      });
    }
    return NextResponse.json({
      success: true
    });
  } catch (e) {
    if (e instanceof TokenExpiredError)
      return NextResponse.json({ success: true });
    console.error('Logout failed:', (e as { code?: string })?.code);
    return NextResponse.json({
      success: true,
      message: 'logout error'
    });
  }
};
