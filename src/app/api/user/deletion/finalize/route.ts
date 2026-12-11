import { clearAuthCookies } from '@app/api/_lib/authCookies';
import client from '@libs/server/client';
import { finalizeUserDeletion } from '@libs/server/userDeletionFinalization';
import { readDeletionLoginChallenge } from '@libs/server/userDeletion';
import {
  clearDeletionDecisionCookie,
  isSameOriginRequest,
  readDeletionDecisionCookie
} from '@app/api/_lib/deletionDecisionCookie';
import { NextRequest, NextResponse } from 'next/server';

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request))
    return NextResponse.json({ ok: false }, { status: 403 });

  const decisionToken = readDeletionDecisionCookie(request);
  if (!decisionToken)
    return NextResponse.json(
      { ok: false, message: '최종 탈퇴 확인 정보가 없습니다.' },
      { status: 401 }
    );

  let body: {
    confirmFinalDeletion?: unknown;
    deletionRequestedAt?: unknown;
  } | null;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, message: '요청 형식이 올바르지 않습니다.' },
      { status: 400 }
    );
  }
  if (body?.confirmFinalDeletion !== true)
    return NextResponse.json(
      { ok: false, message: '최종 탈퇴 확인이 필요합니다.' },
      { status: 400 }
    );

  let decision: ReturnType<typeof readDeletionLoginChallenge>;
  try {
    decision = readDeletionLoginChallenge(decisionToken);
  } catch {
    return clearDeletionDecisionCookie(
      NextResponse.json(
        {
          ok: false,
          message: '최종 탈퇴 확인이 만료되었습니다. 다시 로그인해주세요.'
        },
        { status: 401 }
      )
    );
  }
  if (body.deletionRequestedAt !== decision.deletionRequestedAt.toISOString())
    return NextResponse.json(
      {
        ok: false,
        message: '현재 탈퇴 신청과 다른 화면입니다. 다시 로그인해주세요.'
      },
      { status: 409 }
    );

  const user = await client.user.findUnique({
    where: { id: decision.userId },
    select: {
      id: true,
      delete: true,
      deletedAt: true,
      deletionStatus: true,
      deletionRequestedAt: true,
      deletionScheduledAt: true
    }
  });
  if (
    !user ||
    user.delete ||
    user.deletedAt ||
    user.deletionStatus !== 'PENDING' ||
    user.deletionRequestedAt?.getTime() !==
      decision.deletionRequestedAt.getTime() ||
    !user.deletionScheduledAt ||
    user.deletionScheduledAt > new Date()
  )
    return clearDeletionDecisionCookie(
      NextResponse.json(
        {
          ok: false,
          message:
            '현재 탈퇴 신청을 확인할 수 없거나 유예기간이 끝나지 않았습니다. 다시 로그인해주세요.'
        },
        { status: 409 }
      )
    );

  try {
    const result = await finalizeUserDeletion(
      user.id,
      decision.deletionRequestedAt
    );
    if (!result.finalized)
      return clearDeletionDecisionCookie(
        NextResponse.json(
          {
            ok: false,
            message: '계정 상태가 변경되어 최종 탈퇴를 처리하지 못했습니다.'
          },
          { status: 409 }
        )
      );
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message.slice(0, 1000)
        : 'Unknown finalization error';
    console.error(
      'User-requested account finalization failed:',
      user.id,
      error
    );
    await client.userDeletionJob.updateMany({
      where: { userId: user.id },
      data: { attempts: { increment: 1 }, lastError: message }
    });
    return NextResponse.json(
      {
        ok: false,
        message: '최종 탈퇴 처리에 실패했습니다. 다시 시도해주세요.'
      },
      { status: 500 }
    );
  }

  const response = NextResponse.json({
    ok: true,
    message: '계정 탈퇴를 최종 처리했습니다.'
  });
  await clearAuthCookies();
  response.cookies.delete('accessToken');
  response.cookies.delete('refreshToken');
  return clearDeletionDecisionCookie(response);
}
