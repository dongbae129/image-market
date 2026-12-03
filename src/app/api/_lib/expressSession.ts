import { sign, verify, type JwtPayload } from 'jsonwebtoken';
import { type SessionClaims } from '@libs/server/sessionVersion';
import { rotateRefreshSession, sessionDB } from '@app/api/_lib/tokenService';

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

export async function refreshThroughExpress(
  refreshToken: string,
  userId: number,
  sessionVersion: number,
  currentOrigin: string
) {
  try {
    const url = new URL('/api/user/restore', process.env.EXPRESS_BACKEND_URL);
    if (url.origin === currentOrigin) return null;
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken })
    });
    if (!response.ok) return null;
    const data = await response.json();
    return bindExpressTokens(
      { accessToken: data.accessToken, refreshToken: data.newRefreshToken },
      userId,
      sessionVersion
    );
  } catch {
    return null;
  }
}

export function rotateSessionByIssuer(
  token: string,
  claims: SessionClaims & { familyId?: string; jti?: string },
  userId: number,
  sessionVersion: number,
  currentOrigin: string,
  legacyIssuer: 'app' | 'express'
) {
  const issuer = claims.refreshIssuer ?? legacyIssuer;
  if (
    issuer === 'app' ||
    (issuer === 'express' && claims.familyId && sessionDB.has(claims.familyId))
  )
    return rotateRefreshSession(
      String(userId),
      sessionVersion,
      claims.familyId,
      claims.jti
    );
  return issuer === 'express'
    ? refreshThroughExpress(token, userId, sessionVersion, currentOrigin)
    : null;
}
