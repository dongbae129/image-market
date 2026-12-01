import { createHash } from 'crypto';
import { createEmailTransport } from '@libs/server/emailTransport';
import client from '@libs/server/client';
import { isActiveAccount } from '@libs/server/userAccount';
import { NextRequest, NextResponse } from 'next/server';

const sha256 = (value: string) =>
  createHash('sha256').update(value).digest('hex');

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    };
    return entities[character];
  });

const sendChangeNotice = async (email: string, newEmail: string) => {
  const safeNewEmail = escapeHtml(newEmail);
  await createEmailTransport().sendMail({
    from: process.env.EMAIL_USER,
    to: email,
    subject: '[IMAGE-MARKET] 이메일 주소 변경 알림',
    text: '계정 이메일 주소가 변경되었습니다. 새 이메일 주소: ' + newEmail,
    html:
      '<p>계정 이메일 주소가 변경되었습니다.</p><p>새 이메일 주소: ' +
      safeNewEmail +
      '</p>'
  });
};

export const POST = async (request: NextRequest) => {
  let body: { token?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, message: 'invalid body' },
      { status: 400 }
    );
  }

  const token = typeof body.token === 'string' ? body.token : '';
  if (!/^[a-f0-9]{64}$/i.test(token)) {
    return NextResponse.json(
      { ok: false, message: 'invalid token' },
      { status: 400 }
    );
  }

  try {
    const changeRequest = await client.emailChangeRequest.findUnique({
      where: { tokenHash: sha256(token) },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            delete: true,
            deletionStatus: true,
            deletedAt: true
          }
        }
      }
    });

    if (!changeRequest) {
      return NextResponse.json(
        { ok: false, message: 'verification request not found' },
        { status: 404 }
      );
    }
    if (changeRequest.expiresAt <= new Date()) {
      await client.emailChangeRequest.delete({
        where: { id: changeRequest.id }
      });
      return NextResponse.json(
        { ok: false, message: 'verification request expired' },
        { status: 410 }
      );
    }
    if (!isActiveAccount(changeRequest.user)) {
      return NextResponse.json(
        { ok: false, message: 'account is not active' },
        { status: 423 }
      );
    }

    const oldEmail = changeRequest.user.email;
    await client.$transaction(async (transaction) => {
      await transaction.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${changeRequest.userId} FOR UPDATE`;
      const account = await transaction.user.findUnique({
        where: { id: changeRequest.userId },
        select: { delete: true, deletionStatus: true, deletedAt: true }
      });
      if (
        !account ||
        account.delete ||
        account.deletionStatus !== 'ACTIVE' ||
        account.deletedAt
      )
        throw new Error('ACCOUNT_NOT_ACTIVE');
      const pending = await transaction.emailChangeRequest.findUnique({
        where: { id: changeRequest.id }
      });
      if (!pending || pending.expiresAt <= new Date()) {
        throw new Error('EMAIL_CHANGE_REQUEST_EXPIRED');
      }

      const changed = await transaction.user.updateMany({
        where: {
          id: changeRequest.userId,
          delete: false,
          deletionStatus: 'ACTIVE',
          deletedAt: null
        },
        data: {
          email: changeRequest.email,
          emailActive: true
        }
      });
      if (!changed.count) throw new Error('ACCOUNT_NOT_ACTIVE');
      await transaction.localUser.updateMany({
        where: { userId: changeRequest.userId },
        data: { email: changeRequest.email }
      });
      await transaction.emailChangeRequest.deleteMany({
        where: { userId: changeRequest.userId }
      });
    });

    try {
      await sendChangeNotice(oldEmail, changeRequest.email);
    } catch (error) {
      console.error(
        'Failed to send the old-address email change notice:',
        error
      );
    }

    return NextResponse.json({ ok: true, message: 'email changed' });
  } catch (error) {
    if (error instanceof Error && error.message === 'ACCOUNT_NOT_ACTIVE')
      return NextResponse.json(
        { ok: false, message: '계정 상태가 변경되었습니다.' },
        { status: 423 }
      );
    const prismaError = error as { code?: string; message?: string };
    if (prismaError.message === 'EMAIL_CHANGE_REQUEST_EXPIRED') {
      return NextResponse.json(
        { ok: false, message: 'verification request expired' },
        { status: 410 }
      );
    }
    if (prismaError.code === 'P2002') {
      return NextResponse.json(
        { ok: false, message: 'email is already in use' },
        { status: 409 }
      );
    }
    console.error('Failed to confirm the account email change:', error);
    return NextResponse.json(
      { ok: false, message: 'failed to confirm email change' },
      { status: 500 }
    );
  }
};
