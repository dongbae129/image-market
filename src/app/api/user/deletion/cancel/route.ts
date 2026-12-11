import { generateAndSaveTokens } from '@app/api/_lib/tokenService';
import { setAuthCookies } from '@app/api/_lib/authCookies';
import client from '@libs/server/client';
import { readDeletionLoginChallenge } from '@libs/server/userDeletion';
import {
  clearDeletionDecisionCookie,
  isSameOriginRequest,
  readDeletionDecisionCookie
} from '@app/api/_lib/deletionDecisionCookie';
import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request))
    return NextResponse.json({ ok: false }, { status: 403 });

  const decisionToken = readDeletionDecisionCookie(request);
  if (!decisionToken)
    return NextResponse.json(
      { ok: false, message: '탈퇴 취소 로그인 정보가 없습니다.' },
      { status: 401 }
    );
  let decision: ReturnType<typeof readDeletionLoginChallenge>;
  try {
    decision = readDeletionLoginChallenge(decisionToken);
  } catch {
    return clearDeletionDecisionCookie(
      NextResponse.json(
        {
          ok: false,
          message: '탈퇴 취소 인증이 만료되었습니다. 다시 로그인해주세요.'
        },
        { status: 401 }
      )
    );
  }

  const body = await request.json().catch(() => null);
  if (body?.deletionRequestedAt !== decision.deletionRequestedAt.toISOString())
    return NextResponse.json(
      {
        ok: false,
        message: '현재 탈퇴 신청과 다른 화면입니다. 다시 로그인해주세요.'
      },
      { status: 409 }
    );

  try {
    const user = await client.user.findUnique({
      where: { id: decision.userId },
      select: {
        id: true,
        delete: true,
        deletedAt: true,
        deletionStatus: true,
        sessionVersion: true,
        deletionRequestedAt: true,
        deletionScheduledAt: true,
        deletionCoinSnapshot: true,
        deletionCouponSnapshot: true,
        deletionProductSnapshot: true
      }
    });
    if (
      !user ||
      user.delete ||
      user.deletedAt ||
      user.deletionStatus !== 'PENDING' ||
      user.deletionRequestedAt?.getTime() !==
        decision.deletionRequestedAt.getTime() ||
      !user.deletionScheduledAt
    ) {
      return clearDeletionDecisionCookie(
        NextResponse.json(
          {
            ok: false,
            message: '현재 탈퇴 신청을 확인할 수 없습니다. 다시 로그인해주세요.'
          },
          { status: 409 }
        )
      );
    }
    await client.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${user.id} FOR UPDATE`;
      const restored = await tx.user.updateMany({
        where: {
          id: user.id,
          delete: false,
          deletedAt: null,
          deletionStatus: 'PENDING',
          deletionRequestedAt: decision.deletionRequestedAt,
          deletionScheduledAt: user.deletionScheduledAt
        },
        data: {
          deletionStatus: 'ACTIVE',
          deletionRequestedAt: null,
          deletionScheduledAt: null,
          deletionCoinSnapshot: null,
          deletionCouponSnapshot: null,
          deletionProductSnapshot: Prisma.DbNull,
          coin: user.deletionCoinSnapshot ?? 0,
          bonusCoupon: user.deletionCouponSnapshot ?? 0
        }
      });
      if (restored.count !== 1) throw new Error('ACCOUNT_STATE_CHANGED');
      await tx.userDeletionJob.deleteMany({
        where: {
          userId: user.id,
          status: { in: ['PENDING', 'SCHEDULED', 'UNLINK_PENDING'] }
        }
      });
    });
    const tokens = await generateAndSaveTokens(
      String(user.id),
      user.sessionVersion
    );
    await setAuthCookies(tokens.accessToken, tokens.refreshToken);
    return clearDeletionDecisionCookie(
      NextResponse.json({
        ok: true,
        message: '탈퇴 신청을 취소했습니다.'
      })
    );
  } catch (error) {
    if (error instanceof Error && error.message === 'ACCOUNT_STATE_CHANGED')
      return clearDeletionDecisionCookie(
        NextResponse.json(
          {
            ok: false,
            message: '계정 상태가 변경되어 탈퇴 취소를 처리하지 못했습니다.'
          },
          { status: 409 }
        )
      );
    console.error('Account deletion cancellation failed:', error);
    return NextResponse.json(
      { ok: false, message: '탈퇴 취소를 처리하지 못했습니다.' },
      { status: 500 }
    );
  }
}
