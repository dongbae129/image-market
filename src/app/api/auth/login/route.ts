import bcrypt from 'bcrypt';
import { cookies } from 'next/headers';
import { findLocalLoginAccount } from '@libs/server/sessionVersion';
import { bindExpressTokens } from '@app/api/_lib/expressSession';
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

  if (
    typeof userId !== 'string' ||
    !userId ||
    typeof password !== 'string' ||
    !password
  )
    return NextResponse.json(
      { success: false, message: '아이디와 비밀번호를 입력해주세요.' },
      { status: 400 }
    );
  const localUser = await findLocalLoginAccount(userId);
  const invalidLogin = () =>
    NextResponse.json(
      {
        success: false,
        message:
          '아이디 또는 비밀번호가 올바르지 않습니다. 입력한 정보를 다시 확인해 주세요.'
      },
      { status: 401 }
    );
  if (!localUser) return invalidLogin();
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
        createDeletionLoginChallenge(
          localUser.userId,
          localUser.user.deletionRequestedAt
        )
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
  } else return invalidLogin();

  const res = await fetch(`${process.env.EXPRESS_BACKEND_URL}/api/authlogin`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId, password })
  });

  if (!res.ok) return invalidLogin();
  const data = (await res.json()) as LoginResponse;
  let tokens: ReturnType<typeof bindExpressTokens>;
  try {
    tokens = bindExpressTokens(
      data,
      localUser.userId,
      localUser.user.sessionVersion
    );
  } catch {
    return NextResponse.json(
      { success: false, message: '로그인 세션을 확인하지 못했습니다.' },
      { status: 503 }
    );
  }
  const cookieStore = await cookies();
  cookieStore.set('accessToken', tokens.accessToken, {
    httpOnly: true,
    path: '/',
    maxAge: data.acEx
  });
  cookieStore.set('refreshToken', tokens.refreshToken, {
    httpOnly: true,
    path: '/',
    maxAge: data.reEx
  });
  return NextResponse.json({
    success: true
  });
}
