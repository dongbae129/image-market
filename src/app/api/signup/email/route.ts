import { randomBytes, randomInt, timingSafeEqual } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import client from '@libs/server/client';
import { createEmailTransport } from '@libs/server/emailTransport';
import {
  hashSignupBrowserToken,
  hashSignupCode,
  normalizeSignupEmail,
  readSignupBrowserHash,
  setSignupEmailCookie,
  SIGNUP_CODE_TTL_MS,
  SIGNUP_MAX_ATTEMPTS,
  SIGNUP_MAX_SENDS,
  SIGNUP_PROOF_TTL_MS,
  SIGNUP_RESEND_MS,
  SIGNUP_SEND_WINDOW_MS
} from '@libs/server/signupEmail';

const failure = (message: string, status: number) =>
  NextResponse.json({ ok: false, message }, { status });

export async function POST(request: NextRequest) {
  if (request.headers.get('origin') !== request.nextUrl.origin)
    return failure('허용되지 않은 요청입니다.', 403);

  const body = await request.json().catch(() => null);
  const email = normalizeSignupEmail(body?.email);
  if (!email) return failure('이메일 주소를 확인해주세요.', 400);
  if (body.action !== 'send' && body.action !== 'verify')
    return failure('허용되지 않은 인증 요청입니다.', 400);

  try {
    const existingAccount = await client.user.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } },
      select: { id: true }
    });
    if (existingAccount) return failure('이미 등록된 이메일입니다.', 409);

    if (body.action === 'send') {
      const browserToken = randomBytes(32).toString('hex');
      const browserHash = hashSignupBrowserToken(browserToken);
      const code = String(randomInt(1_000_000)).padStart(6, '0');
      const codeHash = hashSignupCode(email, browserHash, code);
      const accepted = await client.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(240612, hashtext(${email}))`;
        const now = new Date();
        const previous = await tx.signupEmailVerification.findUnique({
          where: { email }
        });
        const withinWindow =
          previous &&
          now.getTime() - previous.windowStartAt.getTime() <
            SIGNUP_SEND_WINDOW_MS;
        if (
          previous &&
          (now.getTime() - previous.sentAt.getTime() < SIGNUP_RESEND_MS ||
            (withinWindow && previous.sendCount >= SIGNUP_MAX_SENDS))
        )
          return false;

        const data = {
          browserHash,
          codeHash,
          attempts: 0,
          sendCount: withinWindow ? previous.sendCount + 1 : 1,
          windowStartAt: withinWindow ? previous.windowStartAt : now,
          sentAt: now,
          expiresAt: new Date(now.getTime() + SIGNUP_CODE_TTL_MS),
          verifiedAt: null
        };
        await tx.signupEmailVerification.upsert({
          where: { email },
          create: { email, ...data },
          update: data
        });
        return true;
      });
      if (!accepted)
        return failure(
          '인증번호 발송 요청이 많습니다. 잠시 후 다시 시도해주세요.',
          429
        );

      try {
        await createEmailTransport().sendMail({
          from: process.env.EMAIL_USER,
          to: email,
          subject: '[Pinz] 회원가입 인증번호',
          text: `Pinz 회원가입 인증번호는 ${code}입니다. 10분 안에 입력해주세요.`
        });
      } catch (error) {
        await client.signupEmailVerification.updateMany({
          where: { email, browserHash },
          data: { expiresAt: new Date() }
        });
        console.error(
          'Signup verification email delivery failed:',
          (error as { code?: string })?.code
        );
        return failure(
          '인증번호를 보내지 못했습니다. 잠시 후 다시 시도해주세요.',
          503
        );
      }

      const response = NextResponse.json({ ok: true });
      setSignupEmailCookie(response, browserToken);
      return response;
    }

    if (
      typeof body.code !== 'string' ||
      !/^\d{6}$/.test(body.code)
    )
      return failure('인증번호 6자리를 입력해주세요.', 400);
    const browserHash = readSignupBrowserHash(request);
    if (!browserHash) return failure('인증번호를 다시 요청해주세요.', 400);
    const inputHash = hashSignupCode(email, browserHash, body.code);

    const result = await client.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "email" FROM "SignupEmailVerification" WHERE "email" = ${email} FOR UPDATE`;
      const verification = await tx.signupEmailVerification.findUnique({
        where: { email }
      });
      const now = new Date();
      if (
        !verification ||
        verification.browserHash !== browserHash ||
        verification.expiresAt <= now
      )
        return 'expired';
      if (verification.attempts >= SIGNUP_MAX_ATTEMPTS) return 'locked';

      const matches = timingSafeEqual(
        Buffer.from(inputHash),
        Buffer.from(verification.codeHash)
      );
      if (!matches) {
        if (verification.verifiedAt) return 'wrong';
        await tx.signupEmailVerification.update({
          where: { email },
          data: { attempts: { increment: 1 } }
        });
        return verification.attempts + 1 >= SIGNUP_MAX_ATTEMPTS
          ? 'locked'
          : 'wrong';
      }
      if (!verification.verifiedAt)
        await tx.signupEmailVerification.update({
          where: { email },
          data: {
            verifiedAt: now,
            expiresAt: new Date(now.getTime() + SIGNUP_PROOF_TTL_MS)
          }
        });
      return 'verified';
    });
    if (result === 'verified') return NextResponse.json({ ok: true, email });
    if (result === 'locked')
      return failure(
        '입력 횟수를 초과했습니다. 인증번호를 다시 요청해주세요.',
        429
      );
    if (result === 'wrong')
      return failure('인증번호가 일치하지 않습니다.', 400);
    return failure(
      '인증번호가 만료되었거나 새 번호가 발송됐습니다. 인증번호를 다시 요청해주세요.',
      400
    );
  } catch (error) {
    console.error(
      'Signup email verification failed:',
      (error as { code?: string })?.code
    );
    return failure(
      '이메일 인증을 처리하지 못했습니다. 잠시 후 다시 시도해주세요.',
      503
    );
  }
}
