import { clearAuthCookies, writeAuthCookies } from '@app/api/_lib/authCookies';
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

export async function proxy(request: NextRequest) {
  const accessToken = request.cookies.get('accessToken')?.value;
  const refreshToken = request.cookies.get('refreshToken')?.value;
  const hasToken = accessToken || refreshToken;
  const { pathname } = request.nextUrl;
  // 보호할 페이지 경로 설정
  // const isProtectedPath = request.nextUrl.pathname.startsWith('/profile');
  if (
    hasToken &&
    (pathname.startsWith('/signin') || pathname.startsWith('/signup'))
  ) {
    const stateResponse = await fetch(
      new URL('/api/auth/session-state', request.url),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessToken, refreshToken })
      }
    );
    if (stateResponse.ok)
      return NextResponse.redirect(new URL('/', request.url));
    return clearAuthCookies(NextResponse.next());
  }

  if (!accessToken && refreshToken) {
    const res = await fetch(new URL('/api/user/restore', request.url), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken })
    });
    if (res.ok) {
      const response = NextResponse.next();
      try {
        const { accessToken, newRefreshToken } = await res.json();
        writeAuthCookies(response.cookies, accessToken, newRefreshToken);
        return response;
      } catch {
        // Never install a partial or expired pair.
        return new NextResponse(null, { status: 503 });
      }
    }
    if (res.status === 409 || res.status === 503)
      return new NextResponse(null, { status: res.status });
    return clearAuthCookies(
      NextResponse.redirect(new URL('/signin', request.url))
    );
  }

  return NextResponse.next();
}

// 미들웨어를 거칠 경로만 매칭하여 성능 최적화
// matcher: ['/', '/profile/:path*']
export const config = {
  matcher: ['/', '/profile/:path*', '/admin/:path*', '/signin', '/signup']
};
