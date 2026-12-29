import { NextResponse } from 'next/server';
import { writeAuthCookies } from '@app/api/_lib/authCookies';
import { setDeletionDecisionCookie } from '@app/api/_lib/deletionDecisionCookie';
import {
  loginCredentials,
  loginSession,
  pendingLogin
} from '@app/api/_lib/loginContract';

function unavailable() {
  return NextResponse.json(
    {
      success: false,
      message: '로그인 서비스를 이용할 수 없습니다. 잠시 후 다시 시도해 주세요.'
    },
    { status: 503 }
  );
}

export async function POST(request: Request) {
  const input = loginCredentials.safeParse(
    await request.json().catch(() => null)
  );
  if (!input.success) {
    return NextResponse.json(
      { success: false, message: '아이디와 비밀번호를 입력해주세요.' },
      { status: 400 }
    );
  }

  const backend = process.env.EXPRESS_BACKEND_URL;
  const secret = process.env.AUTH_BFF_SECRET;
  if (!backend || !secret) return unavailable();

  try {
    const response = await fetch(new URL('/api/authlogin', backend), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${secret}`
      },
      body: JSON.stringify(input.data),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(10_000)
    });
    const data = await response.json();

    if (response.status === 200) {
      const session = loginSession.parse(data);
      const result = NextResponse.json({ success: true });
      writeAuthCookies(
        result.cookies,
        session.accessToken,
        session.refreshToken,
        {
          access: session.acEx,
          refresh: session.reEx
        }
      );
      return result;
    }

    if (response.status === 423) {
      const { decisionToken, ...decision } = pendingLogin.parse(data);
      return setDeletionDecisionCookie(
        NextResponse.json(
          {
            ok: false,
            ...decision,
            message: decision.deletionExpired
              ? '탈퇴 유예기간이 끝났습니다. 최종 탈퇴 여부를 선택해주세요.'
              : '탈퇴 신청된 계정입니다. 탈퇴를 취소하거나 로그인을 종료할 수 있습니다.'
          },
          { status: 423 }
        ),
        decisionToken
      );
    }

    if (response.status === 401 && data?.code === 'INVALID_CREDENTIALS') {
      return NextResponse.json(
        {
          success: false,
          message:
            '아이디 또는 비밀번호가 올바르지 않습니다. 입력한 정보를 다시 확인해 주세요.'
        },
        { status: 401 }
      );
    }
    if (response.status === 403 && data?.code === 'ACCOUNT_DELETED') {
      return NextResponse.json(
        { message: '탈퇴가 완료된 계정입니다.' },
        { status: 403 }
      );
    }
    return unavailable();
  } catch {
    return unavailable();
  }
}
