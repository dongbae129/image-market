import client from '@libs/server/client';
import bcrypt from 'bcrypt';
import { Prisma } from '@prisma/client';
import { getLoginIdDigest } from '@libs/server/userDeletion';
import {
  clearSignupEmailCookie,
  findVerifiedSignupEmail,
  normalizeSignupEmail
} from '@libs/server/signupEmail';
import { isSignupLoginIdAvailable } from '@libs/server/signupLoginId';
import { getSignupPasswordError } from '@libs/signupPassword';
import { NextRequest, NextResponse } from 'next/server';

const failure = (message: string, status: number) =>
  NextResponse.json({ ok: false, message }, { status });

export async function POST(request: NextRequest) {
  if (request.headers.get('origin') !== request.nextUrl.origin)
    return failure('허용되지 않은 요청입니다.', 403);

  const body = await request.json().catch(() => null);
  const email = normalizeSignupEmail(body?.email);
  const name = typeof body?.name === 'string' ? body.name.trim() : '';
  const userId = typeof body?.userId === 'string' ? body.userId.trim() : '';
  const password = body?.password;
  if (!email || !name || !userId || typeof password !== 'string' || !password)
    return failure('가입 정보를 모두 입력해주세요.', 400);
  if (password !== body.passwordConfirmation)
    return failure('비밀번호와 비밀번호 확인이 일치하지 않습니다.', 400);
  const passwordError = getSignupPasswordError(password, userId);
  if (passwordError) return failure(passwordError, 400);

  const needsVerification = () =>
    NextResponse.json(
      {
        ok: false,
        code: 'EMAIL_VERIFICATION_REQUIRED',
        message: '이메일 인증이 필요하거나 만료됐습니다. 다시 인증해주세요.'
      },
      { status: 403 }
    );
  try {
    const verification = await findVerifiedSignupEmail(request, email);
    if (!verification) return needsVerification();
    const whereVerified = {
      email,
      browserHash: verification.browserHash,
      verifiedAt: { not: null }
    };

    const digest = getLoginIdDigest(userId);
    const hashedPassword = await bcrypt.hash(password, 10);

    const result = await client.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(240613, hashtext(${digest}))`;
      const consumed = await tx.signupEmailVerification.deleteMany({
        where: { ...whereVerified, expiresAt: { gt: new Date() } }
      });
      if (!consumed.count) return false;
      const [idAvailable, existingEmail] = await Promise.all([
        isSignupLoginIdAvailable(tx, userId, digest),
        tx.user.findFirst({
          where: { email: { equals: email, mode: 'insensitive' } },
          select: { id: true }
        })
      ]);
      if (!idAvailable) throw new Error('LOGIN_ID_UNAVAILABLE');
      if (existingEmail) throw new Error('SIGNUP_CONFLICT');

      await tx.user.create({
        data: {
          name,
          email,
          emailActive: true,
          localUser: {
            create: { memId: userId, email, password: hashedPassword }
          }
        }
      });
      return true;
    });
    if (!result) return needsVerification();
    const response = NextResponse.json({ ok: true });
    clearSignupEmailCookie(response);
    return response;
  } catch (error) {
    if (error instanceof Error && error.message === 'LOGIN_ID_UNAVAILABLE')
      return NextResponse.json(
        {
          ok: false,
          code: 'LOGIN_ID_UNAVAILABLE',
          message: '사용할 수 없는 아이디입니다. 다른 아이디를 입력해주세요.'
        },
        { status: 409 }
      );
    if (
      (error instanceof Error && error.message === 'SIGNUP_CONFLICT') ||
      (error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002')
    )
      return failure('이미 사용 중인 아이디 또는 이메일입니다.', 409);

    console.error('Signup failed:', (error as { code?: string })?.code);
    return failure(
      '가입을 완료하지 못했습니다. 잠시 후 다시 시도해주세요.',
      503
    );
  }
}
