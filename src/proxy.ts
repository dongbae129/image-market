import { postAuthBackend } from '@app/api/_lib/authBackend';
import { writeAuthCookies } from '@app/api/_lib/authCookies';
import { restoreSession } from '@app/api/_lib/restoreSession';
import { decode } from 'jsonwebtoken';
import { NextResponse, type NextRequest } from 'next/server';

// This is a refresh hint only. Service APIs still verify access and ownership.
function needsRefresh(accessToken?: string) {
  if (!accessToken) return true;
  const claims = decode(accessToken);
  const exp = typeof claims === 'object' ? claims?.exp : undefined;
  return !exp || !Number.isSafeInteger(exp) || exp * 1000 <= Date.now();
}

function retryPage(status: 409 | 503) {
  const message =
    status === 409
      ? '다른 요청에서 로그인을 갱신하고 있습니다.'
      : '로그인 상태를 확인할 수 없습니다.';
  return new NextResponse(
    `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>로그인 상태 확인</title><main><p>${message} 잠시 후 다시 시도해 주세요.</p><a href="">다시 시도</a></main></html>`,
    {
      status,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store'
      }
    }
  );
}

function anonymous(request: NextRequest) {
  // Strip only this SSR request. A Set-Cookie deletion could race a new login.
  request.cookies.delete('accessToken');
  request.cookies.delete('refreshToken');
  return NextResponse.next({ request: { headers: request.headers } });
}

export async function proxy(request: NextRequest) {
  const accessToken = request.cookies.get('accessToken')?.value;
  const refreshToken = request.cookies.get('refreshToken')?.value;
  const { pathname } = request.nextUrl;

  try {
    if (
      (accessToken || refreshToken) &&
      (pathname === '/signin' || pathname === '/signup')
    ) {
      const response = await postAuthBackend('/api/auth/session-state', {
        accessToken,
        refreshToken
      });
      if (response.status === 409) return retryPage(409);
      const state = await response.json();
      if (response.status === 200 && state?.active === true)
        return NextResponse.redirect(new URL('/', request.url));
      if (response.status === 401 && state?.active === false)
        return anonymous(request);
      return retryPage(503);
    }

    if (!refreshToken || !needsRefresh(accessToken)) return NextResponse.next();

    const result = await restoreSession(refreshToken);
    if (result.status === 409 || result.status === 503)
      return retryPage(result.status);
    if (result.status !== 200) {
      if (pathname.startsWith('/admin'))
        return NextResponse.redirect(new URL('/signin', request.url));
      return anonymous(request);
    }

    request.cookies.set('accessToken', result.accessToken);
    request.cookies.set('refreshToken', result.refreshToken);
    const response = NextResponse.next({
      request: { headers: request.headers }
    });
    writeAuthCookies(response.cookies, result.accessToken, result.refreshToken);
    return response;
  } catch {
    return retryPage(503);
  }
}

export const config = {
  matcher: ['/', '/profile/:path*', '/admin/:path*', '/signin', '/signup']
};
