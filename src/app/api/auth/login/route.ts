import { cookies } from 'next/headers';
import client from '@libs/server/client';
import bcrypt from 'bcrypt';
import { createDeletionLoginChallenge } from '@libs/server/userDeletion';
import { setDeletionDecisionCookie } from '@app/api/_lib/deletionDecisionCookie';
import { NextRequest, NextResponse } from 'next/server';

type LoginResponse = {
  accessToken: string;
  refreshToken: string;
  acEx: number;
  reEx: number;
};
export async function POST(req: NextRequest) {
  const { userId, password } = await req.json();

  const localUser = await client.localUser.findFirst({
    where: { memId: userId },
    include: { user: true }
  });
  if (localUser && (await bcrypt.compare(password, localUser.password))) {
    if (
      localUser.user.deletionStatus === 'PENDING' &&
      localUser.user.deletionRequestedAt &&
      !localUser.user.deletedAt
    ) {
      const finalConfirmation = Boolean(
        localUser.user.deletionScheduledAt &&
          localUser.user.deletionScheduledAt <= new Date()
      );
      const response = NextResponse.json(
        {
          ok: false,
          pendingDeletion: true,
          deletionRequestedAt: localUser.user.deletionRequestedAt,
          deletionScheduledAt: localUser.user.deletionScheduledAt,
          deletionExpired: finalConfirmation,
          message:
            '탈퇴 신청된 계정입니다. 탈퇴를 취소하거나 로그인을 종료할 수 있습니다.'
        },
        { status: 423 }
      );
      return setDeletionDecisionCookie(
        response,
        createDeletionLoginChallenge(localUser.userId, localUser.user.deletionRequestedAt)
      );
    }
    if (
      localUser.user.delete ||
      localUser.user.deletionStatus !== 'ACTIVE' ||
      localUser.user.deletedAt
    ) {
      return NextResponse.json(
        { message: '탈퇴가 완료된 계정입니다.' },
        { status: 403 }
      );
    }
  }

  const res = await fetch(`${process.env.EXPRESS_BACKEND_URL}/api/authlogin`, {
    method: 'POST',
    headers: { 'Contest-Type': 'application/json' },
    body: JSON.stringify({ userId, password })
  });

  console.log(res, 'auth/ res test');
  if (!res.ok)
    return NextResponse.json(
      {
        success: false,
        message:
          '아이디 또는 비밀번호가 올바르지 않습니다. 입력한 정보를 다시 확인해 주세요.'
      },
      {
        status: 401
      }
    );
  const data = (await res.json()) as LoginResponse;
  const cookieStore = await cookies();
  const { accessToken, refreshToken, acEx, reEx } = data;
  cookieStore.set('accessToken', accessToken, {
    httpOnly: true,
    path: '/',
    maxAge: acEx
  });
  cookieStore.set('refreshToken', refreshToken, {
    httpOnly: true,
    path: '/',
    maxAge: reEx
  });
  return NextResponse.json({
    success: true
  });
}
