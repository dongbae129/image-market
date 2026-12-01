import client from '@libs/server/client';
import bcrypt from 'bcrypt';

import { NextRequest, NextResponse } from 'next/server';
import { generateAndSaveTokens } from '@app/api/_lib/tokenService';
import { createDeletionLoginChallenge } from '@libs/server/userDeletion';
import { setDeletionDecisionCookie } from '@app/api/_lib/deletionDecisionCookie';

export const POST = async (req: NextRequest) => {
  const body = await req.json();
  const { userId, password } = body;
  if (userId === '' || password === '') {
    return NextResponse.json(
      {
        error: 'id and password is required!'
      },
      {
        status: 400
      }
    );
  }
  try {
    const localUser = await client.localUser.findFirst({
      where: {
        memId: userId
      }
    });
    console.log(localUser, 'localUser');
    if (!localUser) {
      return NextResponse.json(
        {
          message: 'invalid id or wrong password'
        },
        {
          status: 401
        }
      );
    }
    const mainUser = await client.user.findUnique({
      where: {
        id: localUser.userId
      }
    });
    console.log(mainUser, 'mainUser');

    if (!mainUser) {
      return NextResponse.json(
        {
          message: 'invalid id or wrong password'
        },
        {
          status: 401
        }
      );
    } else if (
      mainUser?.deletionStatus === 'PENDING' &&
      mainUser.deletionRequestedAt &&
      !mainUser.deletedAt
    ) {
      const comparepassw = await bcrypt.compare(password, localUser.password);
      if (!comparepassw) {
        return NextResponse.json(
          { message: 'invalid id or wrong password' },
          { status: 401 }
        );
      }
      const finalConfirmation = Boolean(
        mainUser.deletionScheduledAt &&
          mainUser.deletionScheduledAt <= new Date()
      );
      const response = NextResponse.json(
        {
          pendingDeletion: true,
          deletionRequestedAt: mainUser.deletionRequestedAt,
          deletionScheduledAt: mainUser.deletionScheduledAt,
          deletionExpired: finalConfirmation,
          message: finalConfirmation
            ? '탈퇴 유예기간이 끝났습니다. 최종 탈퇴 여부를 선택해주세요.'
            : '탈퇴 신청된 계정입니다. 취소 여부만 선택할 수 있습니다.'
        },
        { status: 423 }
      );
      return setDeletionDecisionCookie(
        response,
        createDeletionLoginChallenge(mainUser.id, mainUser.deletionRequestedAt)
      );
    } else if (
      mainUser?.delete ||
      mainUser?.deletionStatus !== 'ACTIVE' ||
      mainUser?.deletedAt
    ) {
      return NextResponse.json(
        {
          message: 'already deleted user'
        },
        {
          status: 401
        }
      );
    }
    const comparepassw = await bcrypt.compare(password, localUser.password);
    if (comparepassw) {
      const { accessToken, refreshToken } = generateAndSaveTokens(
        mainUser.id.toString()
      );

      return NextResponse.json({
        message: 'login success',
        refreshToken,
        accessToken,
        acEx: 60 * 15,
        reEx: 60 * 60 * 24 * 14
      });
    } else {
      return NextResponse.json(
        {
          ok: false,
          message: 'password is incorrected'
        },
        {
          status: 401
        }
      );
    }
  } catch (error) {
    console.error(error, 'ERRERR');
    return NextResponse.json(
      {
        message: 'login server error'
      },
      {
        status: 500
      }
    );
  }
};
