import { NextRequest, NextResponse } from 'next/server';
import client from '@libs/server/client';
import { isSignupLoginIdAvailable } from '@libs/server/signupLoginId';
import {
  findVerifiedSignupEmail,
  normalizeSignupEmail
} from '@libs/server/signupEmail';

export async function POST(request: NextRequest) {
  if (request.headers.get('origin') !== request.nextUrl.origin)
    return NextResponse.json({ ok: false }, { status: 403 });

  const body = await request.json().catch(() => null);
  const email = normalizeSignupEmail(body?.email);
  const userId = typeof body?.userId === 'string' ? body.userId.trim() : '';
  if (!email || !userId)
    return NextResponse.json(
      { ok: false, message: '로그인 아이디를 입력해주세요.' },
      { status: 400 }
    );

  try {
    if (!(await findVerifiedSignupEmail(request, email)))
      return NextResponse.json(
        {
          ok: false,
          code: 'EMAIL_VERIFICATION_REQUIRED',
          message: '이메일 인증이 필요하거나 만료됐습니다. 다시 인증해주세요.'
        },
        { status: 403 }
      );

    const available = await isSignupLoginIdAvailable(client, userId);
    return NextResponse.json({ ok: true, available });
  } catch (error) {
    console.error(
      'Signup login ID check failed:',
      (error as { code?: string })?.code
    );
    return NextResponse.json(
      {
        ok: false,
        message: '아이디를 확인하지 못했습니다. 잠시 후 다시 시도해주세요.'
      },
      { status: 503 }
    );
  }
}
