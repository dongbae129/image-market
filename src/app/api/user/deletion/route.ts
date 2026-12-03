import bcrypt from 'bcrypt';
import {
  getAuthenticatedAccount,
  isActiveAccount
} from '@libs/server/userAccount';
import client from '@libs/server/client';
import {
  DELETION_GRACE_PERIOD_MS,
  readDeletionReauthProof
} from '@libs/server/userDeletion';
import { clearAuthCookies } from '@app/api/_lib/authCookies';
import { NextRequest, NextResponse } from 'next/server';

export async function POST(request: NextRequest) {
  const { auth, user } = await getAuthenticatedAccount();
  if (auth.checkError || !auth.userId)
    return NextResponse.json(
      { ok: false, message: '로그인이 필요합니다.' },
      { status: 401 }
    );
  if (!user || !isActiveAccount(user))
    return NextResponse.json(
      { ok: false, message: '계정 상태를 확인할 수 없습니다.' },
      { status: 423 }
    );

  let body: {
    password?: unknown;
    reauthProof?: unknown;
    acceptBalanceLoss?: unknown;
    loginId?: unknown;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, message: '요청 형식이 올바르지 않습니다.' },
      { status: 400 }
    );
  }
  if (body.acceptBalanceLoss !== true || typeof body.loginId !== 'string') {
    return NextResponse.json(
      { ok: false, message: '잔액 소멸에 동의하고 로그인 ID를 입력해주세요.' },
      { status: 400 }
    );
  }
  const localUser = await client.localUser.findUnique({
    where: { userId: user.id },
    select: { memId: true, password: true }
  });
  const expectedLoginId = localUser?.memId ?? user.email;
  let reauthenticated = Boolean(
    localUser &&
      typeof body.password === 'string' &&
      (await bcrypt.compare(body.password, localUser.password))
  );
  if (
    !reauthenticated &&
    user.socialUser &&
    typeof body.reauthProof === 'string'
  ) {
    let reauthenticatedUserId: number;
    try {
      reauthenticatedUserId = readDeletionReauthProof(body.reauthProof);
    } catch {
      reauthenticatedUserId = 0;
    }
    reauthenticated = reauthenticatedUserId === user.id;
  }
  if (!reauthenticated || body.loginId !== expectedLoginId) {
    return NextResponse.json(
      { ok: false, message: '재인증 또는 로그인 ID가 일치하지 않습니다.' },
      { status: 403 }
    );
  }

  const now = new Date();
  const scheduledAt = new Date(now.getTime() + DELETION_GRACE_PERIOD_MS);
  try {
    await client.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${user.id} FOR UPDATE`;
      const current = await tx.user.findUnique({
        where: { id: user.id },
        select: {
          coin: true,
          bonusCoupon: true,
          deletionStatus: true,
          delete: true,
          deletedAt: true
        }
      });
      if (
        !current ||
        current.delete ||
        current.deletionStatus !== 'ACTIVE' ||
        current.deletedAt
      )
        throw new Error('ACCOUNT_STATE_CHANGED');
      const activeProductIds = await tx.product
        .findMany({
          where: { userId: user.id, saleStatus: 'ACTIVE' },
          select: { id: true }
        })
        .then((items) => items.map((item) => item.id));
      const changed = await tx.user.updateMany({
        where: {
          id: user.id,
          delete: false,
          deletionStatus: 'ACTIVE',
          deletedAt: null,
          sessionVersion: auth.sessionVersion
        },
        data: {
          deletionStatus: 'PENDING',
          deletionRequestedAt: now,
          deletionScheduledAt: scheduledAt,
          deletionCoinSnapshot: current.coin,
          deletionCouponSnapshot: current.bonusCoupon,
          deletionProductSnapshot: activeProductIds
        }
      });
      if (changed.count !== 1) throw new Error('ACCOUNT_STATE_CHANGED');
      await tx.emailChangeRequest.deleteMany({ where: { userId: user.id } });
      const social = await tx.socialUser.findUnique({
        where: { userId: user.id },
        select: { type: true, socialId: true }
      });
      await tx.userDeletionJob.upsert({
        where: { userId: user.id },
        create: {
          userId: user.id,
          provider: social?.type ?? null,
          providerUserId: social?.socialId ?? null,
          status: 'SCHEDULED'
        },
        update: {
          provider: social?.type ?? null,
          providerUserId: social?.socialId ?? null,
          status: 'SCHEDULED',
          attempts: 0,
          lastError: null
        }
      });
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'ACCOUNT_STATE_CHANGED')
      return NextResponse.json(
        {
          ok: false,
          message: '계정 상태가 변경되어 탈퇴 신청을 처리하지 못했습니다.'
        },
        { status: 409 }
      );
    console.error('Account deletion request failed:', error);
    return NextResponse.json(
      { ok: false, message: '탈퇴 신청을 처리하지 못했습니다.' },
      { status: 500 }
    );
  }
  const response = NextResponse.json({
    ok: true,
    deletionScheduledAt: scheduledAt
  });
  await clearAuthCookies();
  response.cookies.delete('accessToken');
  response.cookies.delete('refreshToken');
  return response;
}
