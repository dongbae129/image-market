import bcrypt from 'bcrypt';
import client from '@libs/server/client';
import {
  hashRecoveryValue,
  passwordRecoveryFingerprint
} from '@libs/server/accountRecovery';
import { isActiveAccount } from '@libs/server/userAccount';
import { getSignupPasswordError } from '@libs/signupPassword';
import { NextRequest, NextResponse } from 'next/server';

const failure = (message: string, status: number) =>
  NextResponse.json({ ok: false, message }, { status });
const invalidLink = () =>
  failure('재설정 링크가 만료됐거나 이미 사용됐습니다.', 400);

export async function POST(request: NextRequest) {
  if (request.headers.get('origin') !== request.nextUrl.origin)
    return failure('허용되지 않은 요청입니다.', 403);

  const body = await request.json().catch(() => null);
  if (typeof body?.token !== 'string' || !/^[a-f0-9]{64}$/.test(body.token))
    return invalidLink();
  const { password, passwordConfirmation } = body;
  if (typeof password !== 'string' || password !== passwordConfirmation)
    return failure('비밀번호와 비밀번호 확인이 일치하지 않습니다.', 400);

  const tokenHash = hashRecoveryValue(body.token);
  try {
    const recovery = await client.accountRecoveryRequest.findUnique({
      where: { tokenHash },
      include: {
        user: {
          select: {
            email: true,
            delete: true,
            deletionStatus: true,
            deletedAt: true,
            localUser: { select: { memId: true, password: true } }
          }
        }
      }
    });
    if (
      !recovery ||
      recovery.kind !== 'password' ||
      recovery.expiresAt <= new Date() ||
      !isActiveAccount(recovery.user) ||
      !recovery.user.localUser ||
      recovery.passwordFingerprint !==
        passwordRecoveryFingerprint(
          recovery.user.email,
          recovery.user.localUser.password
        )
    )
      return invalidLink();

    const passwordError = getSignupPasswordError(
      password,
      recovery.user.localUser.memId
    );
    if (passwordError) return failure(passwordError, 400);

    const previousPassword = recovery.user.localUser.password;
    const nextPassword = await bcrypt.hash(password, 10);
    const changed = await client.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${recovery.userId} FOR UPDATE`;
      const current = await tx.user.findUnique({
        where: { id: recovery.userId },
        select: {
          email: true,
          delete: true,
          deletionStatus: true,
          deletedAt: true
        }
      });
      if (
        !current ||
        current.email !== recovery.user.email ||
        !isActiveAccount(current)
      )
        return false;
      const consumed = await tx.accountRecoveryRequest.updateMany({
        where: {
          userId: recovery.userId,
          kind: 'password',
          tokenHash,
          expiresAt: { gt: new Date() }
        },
        data: { tokenHash: null, passwordFingerprint: null }
      });
      if (!consumed.count) return false;
      const updated = await tx.localUser.updateMany({
        where: { userId: recovery.userId, password: previousPassword },
        data: { password: nextPassword }
      });
      if (updated.count !== 1) return false;
      await tx.user.update({
        where: { id: recovery.userId },
        data: { sessionVersion: { increment: 1 } }
      });
      return true;
    });

    return changed ? NextResponse.json({ ok: true }) : invalidLink();
  } catch (error) {
    console.error('Password reset failed:', (error as { code?: string })?.code);
    return failure(
      '비밀번호를 재설정하지 못했습니다. 잠시 후 다시 시도해주세요.',
      503
    );
  }
}
