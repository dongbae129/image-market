import { createHash, randomBytes } from 'crypto';
import bcrypt from 'bcrypt';
import { createEmailTransport } from '@libs/server/emailTransport';
import {
  getAuthenticatedAccount,
  isActiveAccount
} from '@libs/server/userAccount';
import client from '@libs/server/client';
import { NextRequest, NextResponse } from 'next/server';
import { readEmailReauthProof } from '@libs/server/userDeletion';

const TOKEN_LIFETIME_MS = 30 * 60 * 1000;

const sha256 = (value: string) =>
  createHash('sha256').update(value).digest('hex');

export const POST = async (request: NextRequest) => {
  const { auth, user } = await getAuthenticatedAccount();
  if (auth.checkError || !auth.userId) {
    return NextResponse.json(
      { ok: false, message: 'need to login' },
      { status: 401 }
    );
  }
  if (!user) {
    return NextResponse.json(
      { ok: false, message: 'not user' },
      { status: 404 }
    );
  }
  if (!isActiveAccount(user)) {
    return NextResponse.json(
      { ok: false, message: 'account is not active' },
      { status: 423 }
    );
  }
  let body: { email?: unknown; password?: unknown; reauthProof?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, message: 'invalid body' },
      { status: 400 }
    );
  }

  const email =
    typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json(
      { ok: false, message: 'invalid email' },
      { status: 400 }
    );
  }
  if (email === user.email.toLowerCase()) {
    return NextResponse.json(
      { ok: false, message: 'new email matches the current email' },
      { status: 400 }
    );
  }
  try {
    const localUser = await client.localUser.findUnique({
      where: { userId: user.id },
      select: { password: true }
    });
    let reauthenticated = Boolean(
      localUser &&
        password &&
        (await bcrypt.compare(password, localUser.password))
    );
    if (
      !reauthenticated &&
      user.socialUser &&
      typeof body.reauthProof === 'string'
    ) {
      let reauthenticatedUserId = 0;
      try {
        reauthenticatedUserId = readEmailReauthProof(body.reauthProof);
      } catch {
        reauthenticatedUserId = 0;
      }
      reauthenticated = reauthenticatedUserId === user.id;
    }
    if (!reauthenticated)
      return NextResponse.json(
        { ok: false, message: '비밀번호 또는 카카오 재인증이 필요합니다.' },
        { status: 403 }
      );

    const emailInUse = await client.user.findUnique({
      where: { email },
      select: { id: true }
    });
    const requestInUse = await client.emailChangeRequest.findUnique({
      where: { email },
      select: { userId: true }
    });
    if (
      (emailInUse && emailInUse.id !== user.id) ||
      (requestInUse && requestInUse.userId !== user.id)
    ) {
      return NextResponse.json(
        { ok: false, message: 'email is already in use' },
        { status: 409 }
      );
    }

    const token = randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + TOKEN_LIFETIME_MS);
    const changeRequest = await client.$transaction(async (transaction) => {
      await transaction.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${user.id} FOR UPDATE`;
      const current = await transaction.user.findUnique({
        where: { id: user.id },
        select: { delete: true, deletionStatus: true, deletedAt: true }
      });
      if (
        !current ||
        current.delete ||
        current.deletionStatus !== 'ACTIVE' ||
        current.deletedAt
      )
        throw new Error('ACCOUNT_NOT_ACTIVE');
      await transaction.emailChangeRequest.deleteMany({
        where: { userId: user.id }
      });
      return transaction.emailChangeRequest.create({
        data: {
          userId: user.id,
          email,
          tokenHash: sha256(token),
          expiresAt
        }
      });
    });

    const confirmationUrl = new URL(
      '/profile/settings/email',
      request.nextUrl.origin
    );
    confirmationUrl.searchParams.set('token', token);

    try {
      await createEmailTransport().sendMail({
        from: process.env.EMAIL_USER,
        to: email,
        subject: '[IMAGE-MARKET] 이메일 변경 확인',
        text:
          '이메일 변경을 완료하려면 30분 안에 다음 링크를 여세요: ' +
          confirmationUrl.toString(),
        html:
          '<p>이메일 변경을 완료하려면 30분 안에 아래 링크를 여세요.</p><p><a href="' +
          confirmationUrl.toString() +
          '">새 이메일 확인</a></p>'
      });
    } catch (error) {
      await client.emailChangeRequest.delete({
        where: { id: changeRequest.id }
      });
      const mailError = error as {
        code?: string;
        responseCode?: number;
        command?: string;
      };
      console.error('Account email verification delivery failed:', {
        code: mailError.code,
        responseCode: mailError.responseCode,
        command: mailError.command
      });
      return NextResponse.json(
        { ok: false, message: 'verification email could not be sent' },
        { status: 503 }
      );
    }

    return NextResponse.json({
      ok: true,
      expiresAt: changeRequest.expiresAt
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'ACCOUNT_NOT_ACTIVE')
      return NextResponse.json(
        { ok: false, message: '계정 상태가 변경되었습니다.' },
        { status: 423 }
      );
    const prismaError = error as { code?: string };
    if (prismaError.code === 'P2002') {
      return NextResponse.json(
        { ok: false, message: 'email is already in use' },
        { status: 409 }
      );
    }
    console.error('Failed to create an account email change request:', error);
    return NextResponse.json(
      { ok: false, message: 'failed to request email change' },
      { status: 500 }
    );
  }
};
