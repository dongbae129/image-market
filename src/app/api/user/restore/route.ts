import { rotateSessionByIssuer } from '@app/api/_lib/expressSession';
import type { RotationResult } from '@app/api/_lib/tokenService';
import { setAuthCookies } from '@app/api/_lib/authCookies';
import { createAccessToken } from '@libs/server/auth';
import { verify, TokenExpiredError } from 'jsonwebtoken';
import { cookies } from 'next/headers';
//   import { NextApiRequest, NextApiResponse } from 'next';
import { NextRequest, NextResponse } from 'next/server';
import client from '@libs/server/client';
import {
  isCurrentSession,
  type RefreshClaims
} from '@libs/server/sessionVersion';

function rotationFailure(status: Exclude<RotationResult['status'], 'rotated'>) {
  if (status === 'duplicate' || status === 'unavailable')
    return NextResponse.json(
      { ok: false, code: status },
      { status: status === 'duplicate' ? 409 : 503 }
    );
  return NextResponse.json(
    { ok: false, message: '다시 로그인해주세요.' },
    { status: 401 }
  );
}

export const GET = async (req: NextRequest) => {
  const cookieStore = await cookies();
  const token = cookieStore.get('refreshToken')?.value;

  if (!token) {
    return NextResponse.json(
      {
        ok: false,
        auth: {
          checkError: false
        },
        message: 'need to login again'
      },
      {
        status: 403
      }
    );
  }
  try {
    const payload = verify(
      token,
      process.env.REFRESH_TOKEN_SECRET
    ) as RefreshClaims;
    const userId = Number(payload.userId ?? payload.id);
    const account = Number.isSafeInteger(userId)
      ? await client.user.findUnique({
          where: { id: userId },
          select: {
            delete: true,
            deletionStatus: true,
            deletedAt: true,
            sessionVersion: true
          }
        })
      : null;
    if (
      !account ||
      account.delete ||
      account.deletionStatus !== 'ACTIVE' ||
      account.deletedAt
    ) {
      return NextResponse.json(
        { ok: false, message: '계정이 탈퇴 신청 또는 완료 상태입니다.' },
        { status: 423 }
      );
    }
    if (!isCurrentSession(payload, account.sessionVersion))
      return NextResponse.json(
        { ok: false, message: '다시 로그인해주세요.' },
        { status: 401 }
      );
    if (
      payload.familyId ||
      payload.jti ||
      payload.refreshIssuer !== undefined ||
      account.sessionVersion > 0
    ) {
      const result = await rotateSessionByIssuer(
        token,
        payload,
        userId,
        account.sessionVersion,
        req.nextUrl.origin,
        'app'
      );
      if (result.status !== 'rotated') return rotationFailure(result.status);
      const { tokens } = result;
      await setAuthCookies(tokens.accessToken, tokens.refreshToken);
      return NextResponse.json({ ok: true, accessToken: tokens.accessToken });
    }
    return NextResponse.json({
      ok: true,
      accessToken: createAccessToken(String(userId), 0, account.sessionVersion)
    });
  } catch (error) {
    if (error instanceof TokenExpiredError) return rotationFailure('expired');
    return NextResponse.json(
      {
        ok: false,
        auth: { checkError: true },
        message: 'need to login, invalid refreshToken'
      },
      { status: 403 }
    );
  }
};
export const POST = async (req: NextRequest) => {
  // const cookie = await cookies();
  const body = await req.json();
  const refreshToken = body.refreshToken;
  // const refreshToken = cookie.get('refreshToken')?.value;
  try {
    if (typeof refreshToken !== 'string' || !refreshToken) {
      return NextResponse.json(
        {
          ok: false,
          auth: {
            checkError: false
          },
          message: 'need to login again'
        },
        {
          status: 403
        }
      );
    }
    const decoded = verify(
      refreshToken,
      process.env.REFRESH_TOKEN_SECRET
    ) as RefreshClaims;
    const userId = Number(decoded.userId);
    if (!Number.isSafeInteger(userId) || userId <= 0)
      return NextResponse.json(
        { ok: false, message: '다시 로그인해주세요.' },
        { status: 401 }
      );

    const account = await client.user.findUnique({
      where: { id: userId },
      select: {
        delete: true,
        deletionStatus: true,
        deletedAt: true,
        sessionVersion: true
      }
    });
    if (
      !account ||
      account.delete ||
      account.deletionStatus !== 'ACTIVE' ||
      account.deletedAt
    ) {
      return NextResponse.json(
        { ok: false, message: '계정이 탈퇴 신청 또는 완료 상태입니다.' },
        { status: 423 }
      );
    }

    if (!isCurrentSession(decoded, account.sessionVersion))
      return NextResponse.json(
        { ok: false, message: '다시 로그인해주세요.' },
        { status: 401 }
      );
    const result = await rotateSessionByIssuer(
      refreshToken,
      decoded,
      userId,
      account.sessionVersion,
      req.nextUrl.origin,
      'app'
    );
    if (result.status !== 'rotated') return rotationFailure(result.status);
    const { tokens } = result;
    return NextResponse.json({
      accessToken: tokens.accessToken,
      newRefreshToken: tokens.refreshToken
    });
  } catch (error) {
    if (error instanceof TokenExpiredError) return rotationFailure('expired');
    console.error(
      'Session restore failed:',
      (error as { code?: string })?.code
    );
    return NextResponse.json(
      {
        message: 'restore server error'
      },
      {
        status: 500
      }
    );
  }

  // let state: StateType = {};
  // verify(refreshToken, process.env.REFRESH_TOKEN_SECRET, (err, payload) => {
  //   if (err) {
  //     state = {
  //       ok: false,
  //       auth: {
  //         checkError: true
  //       },
  //       message: 'need to login, invalid refreshToken'
  //     };
  //     return;
  //   }
  //   console.log(payload, 'restore payload');
  //   const { accessToken, refreshToken } = generateAndSaveTokens(
  //     (payload as JwtPayload).userId
  //   );
  //   // const accessToken = createAccessToken((payload as JwtPayload).id, 0);
  //   state = {
  //     accessToken,
  //     refreshToken
  //   };
  // });
  // if (state?.auth?.checkError)
  //   return NextResponse.json(
  //     {
  //       ...state
  //     },
  //     {
  //       status: 401
  //     }
  //   );

  // return NextResponse.json({
  //   ok: true,
  //   ...state
  // });
};
