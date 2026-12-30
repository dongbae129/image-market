import { sign, verify, type JwtPayload } from 'jsonwebtoken';
import { postAuthBackend } from './authBackend';
import type { RefreshClaims, SessionClaims } from '@libs/server/sessionVersion';
import {
  rotateRefreshSession,
  type RotationResult
} from '@app/api/_lib/tokenService';

type ExpressClaims = JwtPayload &
  SessionClaims & {
    userId?: string | number;
    id?: number;
  };

// Attach the version checked by the app without extending either token's
// expiry or changing the Express refresh family.
function bindExpressToken(
  token: unknown,
  secret: string,
  userId: number,
  sessionVersion: number,
  refresh = false
) {
  if (typeof token !== 'string') throw new Error('Invalid upstream token');
  const claims = verify(token, secret) as ExpressClaims;
  if (
    claims.purpose !== undefined ||
    Number(claims.userId ?? claims.id) !== userId ||
    !Number.isSafeInteger(claims.exp) ||
    (claims.sessionVersion !== undefined &&
      claims.sessionVersion !== sessionVersion)
  )
    throw new Error('Invalid upstream claims');

  return sign(
    {
      ...claims,
      userId: String(userId),
      sessionVersion,
      ...(refresh ? { refreshIssuer: 'express' } : {})
    },
    secret
  );
}

export function bindExpressTokens(
  tokens: { accessToken?: unknown; refreshToken?: unknown },
  userId: number,
  sessionVersion: number
) {
  return {
    accessToken: bindExpressToken(
      tokens.accessToken,
      process.env.ACCESS_TOKEN_SECRET,
      userId,
      sessionVersion
    ),
    refreshToken: bindExpressToken(
      tokens.refreshToken,
      process.env.REFRESH_TOKEN_SECRET,
      userId,
      sessionVersion,
      true
    )
  };
}

async function refreshThroughExpress(
  refreshToken: string,
  userId: number,
  sessionVersion: number,
  currentOrigin: string
): Promise<RotationResult> {
  try {
    const url = new URL('/api/user/restore', process.env.EXPRESS_BACKEND_URL);
    if (url.origin === currentOrigin) return { status: 'invalid' };
    const response = await postAuthBackend('/api/user/restore', {
      refreshToken
    });
    if (response.status === 409) return { status: 'duplicate' };
    if (response.status === 401 || response.status === 423)
      return { status: 'invalid' };
    if (response.status !== 200) return { status: 'unavailable' };
    const data = await response.json();
    const tokens = bindExpressTokens(
      { accessToken: data.accessToken, refreshToken: data.newRefreshToken },
      userId,
      sessionVersion
    );
    return { status: 'rotated', tokens };
  } catch {
    return { status: 'unavailable' };
  }
}

export async function rotateSessionByIssuer(
  token: string,
  claims: RefreshClaims,
  userId: number,
  sessionVersion: number,
  currentOrigin: string,
  legacyIssuer: 'app' | 'express'
): Promise<RotationResult> {
  const issuer = claims.refreshIssuer ?? legacyIssuer;
  if (issuer !== 'app' && issuer !== 'express') return { status: 'invalid' };
  if (issuer === 'app' || claims.familyId) {
    const local = await rotateRefreshSession(
      String(userId),
      sessionVersion,
      claims
    );
    // A legacy Express cookie can still belong to a local login.
    if (issuer === 'app' || local.status !== 'missing') return local;
  }
  return refreshThroughExpress(token, userId, sessionVersion, currentOrigin);
}
