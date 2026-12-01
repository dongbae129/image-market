// src/app/api/auth/restore/route.ts
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { verify, JwtPayload } from 'jsonwebtoken';
import client from '@libs/server/client';

export async function POST() {
  const cookieStore = await cookies();
  const refreshToken = cookieStore.get('refreshToken')?.value;

  if (!refreshToken) {
    return NextResponse.json({ error: '토큰이 없습니다.' }, { status: 401 });
  }

  try {
    const decoded = verify(
      refreshToken,
      process.env.REFRESH_TOKEN_SECRET
    ) as JwtPayload & { userId?: string; id?: number };
    const id = Number(decoded.userId ?? decoded.id);
    const user = Number.isSafeInteger(id)
      ? await client.user.findUnique({
          where: { id },
          select: { delete: true, deletionStatus: true, deletedAt: true }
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
  } catch {
    cookieStore.delete('accessToken');
    cookieStore.delete('refreshToken');
    return NextResponse.json(
      { error: '유효하지 않은 재발급 토큰입니다.' },
      { status: 401 }
    );
  }

  // Express 백엔드에 재발급 요청 (서버 to 서버 통신)
  const backendRes = await fetch(
    `${process.env.EXPRESS_BACKEND_URL}/api/user/restore`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken })
    }
  );

  if (!backendRes.ok) {
    // 백엔드에서 재발급 실패 시 기존 쿠키 삭제
    cookieStore.delete('accessToken');
    cookieStore.delete('refreshToken');
    return NextResponse.json({ error: '재발급 실패' }, { status: 401 });
  }

  const { accessToken, newRefreshToken } = await backendRes.json();

  // 브라우저에 새 토큰을 httpOnly 쿠키로 굽기
  const cookieOptions = {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/'
  };
  cookieStore.set('accessToken', accessToken, {
    ...cookieOptions,
    maxAge: 60 * 15
  }); // 15분
  cookieStore.set('refreshToken', newRefreshToken, {
    ...cookieOptions,
    maxAge: 60 * 60 * 24 * 14
  }); // 14일

  return NextResponse.json({ success: true });
}
