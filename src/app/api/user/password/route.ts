import bcrypt from 'bcrypt';
import client from '@libs/server/client';
import {
  getAuthenticatedAccount,
  isActiveAccount,
  isActiveSessionAccount,
  sessionAccountSelect
} from '@libs/server/userAccount';
import { NextRequest, NextResponse } from 'next/server';

const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_BYTES = 72;

export async function POST(request: NextRequest) {
  const { auth, user } = await getAuthenticatedAccount();
  if (auth.checkError || !auth.userId) {
    return NextResponse.json(
      { ok: false, message: '로그인이 필요합니다.' },
      { status: 401 }
    );
  }
  if (!user) {
    return NextResponse.json(
      { ok: false, message: '계정을 찾을 수 없습니다.' },
      { status: 404 }
    );
  }
  if (!isActiveAccount(user)) {
    return NextResponse.json(
      { ok: false, message: '계정 상태가 비밀번호 변경을 허용하지 않습니다.' },
      { status: 423 }
    );
  }

  let body: {
    currentPassword?: unknown;
    newPassword?: unknown;
    passwordConfirmation?: unknown;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, message: '요청 형식이 올바르지 않습니다.' },
      { status: 400 }
    );
  }

  const { currentPassword, newPassword, passwordConfirmation } = body;
  if (
    typeof currentPassword !== 'string' ||
    typeof newPassword !== 'string' ||
    typeof passwordConfirmation !== 'string' ||
    !currentPassword ||
    !newPassword ||
    !passwordConfirmation
  ) {
    return NextResponse.json(
      { ok: false, message: '모든 비밀번호 입력란을 채워주세요.' },
      { status: 400 }
    );
  }
  if (
    newPassword.length < MIN_PASSWORD_LENGTH ||
    Buffer.byteLength(newPassword, 'utf8') > MAX_PASSWORD_BYTES
  ) {
    return NextResponse.json(
      {
        ok: false,
        message: '새 비밀번호는 8자 이상, 72바이트 이하여야 합니다.'
      },
      { status: 400 }
    );
  }
  if (newPassword !== passwordConfirmation) {
    return NextResponse.json(
      { ok: false, message: '새 비밀번호 확인이 일치하지 않습니다.' },
      { status: 400 }
    );
  }

  const localUser = await client.localUser.findUnique({
    where: { userId: user.id },
    select: { password: true }
  });
  if (!localUser) {
    return NextResponse.json(
      { ok: false, message: '카카오 계정 비밀번호는 카카오에서 변경해주세요.' },
      { status: 400 }
    );
  }
  if (!(await bcrypt.compare(currentPassword, localUser.password))) {
    return NextResponse.json(
      { ok: false, message: '현재 비밀번호가 일치하지 않습니다.' },
      { status: 403 }
    );
  }
  if (newPassword === currentPassword) {
    return NextResponse.json(
      { ok: false, message: '새 비밀번호가 현재 비밀번호와 같습니다.' },
      { status: 400 }
    );
  }

  const hashedPassword = await bcrypt.hash(newPassword, 10);
  try {
    await client.$transaction(async (transaction) => {
      await transaction.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${user.id} FOR UPDATE`;
      const current = await transaction.user.findUnique({
        where: { id: user.id },
        select: sessionAccountSelect
      });
      if (!isActiveSessionAccount(current, auth.sessionVersion))
        throw new Error('ACCOUNT_NOT_ACTIVE');

      const changed = await transaction.localUser.updateMany({
        where: { userId: user.id, password: localUser.password },
        data: { password: hashedPassword }
      });
      if (!changed.count) throw new Error('PASSWORD_CHANGED');
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'ACCOUNT_NOT_ACTIVE') {
      return NextResponse.json(
        { ok: false, message: '계정 상태가 변경되어 처리할 수 없습니다.' },
        { status: 423 }
      );
    }
    if (error instanceof Error && error.message === 'PASSWORD_CHANGED') {
      return NextResponse.json(
        { ok: false, message: '비밀번호가 변경되었습니다. 다시 시도해주세요.' },
        { status: 409 }
      );
    }
    console.error('Failed to change account password:', error);
    return NextResponse.json(
      { ok: false, message: '비밀번호를 변경하지 못했습니다.' },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true, message: '비밀번호를 변경했습니다.' });
}
