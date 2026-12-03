import { randomBytes } from 'crypto';
import client from '@libs/server/client';
import { createEmailTransport } from '@libs/server/emailTransport';
import {
  createPasswordResetUrl,
  hashRecoveryValue,
  passwordRecoveryFingerprint,
  RECOVERY_LINK_TTL_MS,
  RECOVERY_RESEND_MS
} from '@libs/server/accountRecovery';
import { normalizeSignupEmail } from '@libs/server/signupEmail';
import { isActiveAccount } from '@libs/server/userAccount';
import { NextRequest, NextResponse } from 'next/server';

export async function POST(request: NextRequest) {
  if (request.headers.get('origin') !== request.nextUrl.origin)
    return NextResponse.json({ ok: false }, { status: 403 });

  const body = await request.json().catch(() => null);
  const email = normalizeSignupEmail(body?.email);
  const kind = body?.mode;
  if (!email || (kind !== 'id' && kind !== 'password'))
    return NextResponse.json(
      { ok: false, message: '이메일 주소와 요청 유형을 확인해주세요.' },
      { status: 400 }
    );

  const accepted = () => NextResponse.json({ ok: true });
  try {
    const account = await client.user.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } },
      select: { id: true }
    });
    if (!account) return accepted();

    const token = kind === 'password' ? randomBytes(32).toString('hex') : null;
    const delivery = await client.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${account.id} FOR UPDATE`;
      const user = await tx.user.findUnique({
        where: { id: account.id },
        select: {
          email: true,
          delete: true,
          deletionStatus: true,
          deletedAt: true,
          localUser: { select: { memId: true, password: true } }
        }
      });
      if (
        !user ||
        !isActiveAccount(user) ||
        !user.localUser ||
        normalizeSignupEmail(user.email) !== email
      )
        return null;
      const key = { userId: account.id, kind };
      const previous = await tx.accountRecoveryRequest.findUnique({
        where: { userId_kind: key },
        select: { sentAt: true }
      });
      const sentAt = new Date();
      if (
        previous &&
        sentAt.getTime() - previous.sentAt.getTime() < RECOVERY_RESEND_MS
      )
        return null;

      const resetUrl = token ? createPasswordResetUrl(request, token) : null;
      const fields = {
        sentAt,
        expiresAt: new Date(sentAt.getTime() + RECOVERY_LINK_TTL_MS),
        tokenHash: token ? hashRecoveryValue(token) : null,
        passwordFingerprint: token
          ? passwordRecoveryFingerprint(user.email, user.localUser.password)
          : null
      };
      await tx.accountRecoveryRequest.upsert({
        where: { userId_kind: key },
        create: { ...key, ...fields },
        update: fields
      });
      return {
        to: user.email,
        loginId: user.localUser.memId,
        resetUrl,
        sentAt
      };
    });
    if (!delivery) return accepted();

    try {
      await createEmailTransport().sendMail({
        from: process.env.EMAIL_USER,
        to: delivery.to,
        subject:
          kind === 'id'
            ? '[Pinz] 로그인 아이디 안내'
            : '[Pinz] 비밀번호 재설정',
        text: delivery.resetUrl
          ? `아래 링크에서 30분 이내에 새 비밀번호를 설정해주세요.\n\n${delivery.resetUrl}\n\n요청한 적이 없다면 이 메일을 무시해주세요.`
          : `Pinz 로그인 아이디: ${delivery.loginId}\n\n요청한 적이 없다면 이 메일을 무시해주세요.`
      });
    } catch (error) {
      await client.accountRecoveryRequest.deleteMany({
        where: { userId: account.id, kind, sentAt: delivery.sentAt }
      });
      throw error;
    }
    return accepted();
  } catch (error) {
    console.error(
      'Account recovery delivery failed:',
      (error as { code?: string })?.code
    );
    return NextResponse.json(
      {
        ok: false,
        message: '안내 메일을 보내지 못했습니다. 잠시 후 다시 시도해주세요.'
      },
      { status: 503 }
    );
  }
}
