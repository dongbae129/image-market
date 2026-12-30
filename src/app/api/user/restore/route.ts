import { authReply, requireBff } from '@app/api/_lib/authBackend';
import { rotateSessionByIssuer } from '@app/api/_lib/expressSession';
import { readSessionAccount } from '@app/api/_lib/sessionAccount';
import type { NextRequest } from 'next/server';

export async function POST(request: NextRequest) {
  const denied = requireBff(request);
  if (denied) return denied;

  const body = await request.json().catch(() => null);
  const refreshToken = body?.refreshToken;
  if (typeof refreshToken !== 'string' || !refreshToken)
    return authReply({ code: 'INVALID_INPUT' }, 400);

  try {
    const account = await readSessionAccount(refreshToken, 'refresh');
    if (account.status === 'inactive')
      return authReply({ code: 'INACTIVE_ACCOUNT' }, 423);
    if (account.status !== 'valid')
      return authReply({ code: 'INVALID_SESSION' }, 401);

    const result = await rotateSessionByIssuer(
      refreshToken,
      account.claims,
      account.userId,
      account.sessionVersion,
      request.nextUrl.origin,
      'app'
    );
    if (result.status === 'duplicate')
      return authReply({ code: 'duplicate' }, 409);
    if (result.status === 'unavailable')
      return authReply({ code: 'unavailable' }, 503);
    if (result.status !== 'rotated')
      return authReply({ code: 'INVALID_SESSION' }, 401);

    return authReply(
      {
        accessToken: result.tokens.accessToken,
        newRefreshToken: result.tokens.refreshToken
      },
      200
    );
  } catch {
    return authReply({ code: 'unavailable' }, 503);
  }
}
