import { verify } from 'jsonwebtoken';
import client from '@libs/server/client';
import {
  isActiveAccount,
  sessionAccountSelect
} from '@libs/server/userAccount';
import {
  isCurrentSession,
  type RefreshClaims
} from '@libs/server/sessionVersion';

export async function readSessionAccount(
  token: unknown,
  kind: 'access' | 'refresh'
) {
  const secret =
    kind === 'refresh'
      ? process.env.REFRESH_TOKEN_SECRET
      : process.env.ACCESS_TOKEN_SECRET;
  if (!secret) throw new Error('Missing session configuration');
  const invalid = { status: 'invalid' } as const;
  if (typeof token !== 'string') return invalid;
  let claims: RefreshClaims;
  try {
    claims = verify(token, secret) as RefreshClaims;
  } catch {
    return invalid;
  }
  const userId = Number(claims.userId ?? claims.id);
  if (
    claims.purpose !== undefined ||
    !Number.isSafeInteger(claims.exp) ||
    !Number.isSafeInteger(userId) ||
    userId <= 0 ||
    (kind === 'refresh' &&
      claims.refreshIssuer !== undefined &&
      claims.refreshIssuer !== 'app' &&
      claims.refreshIssuer !== 'express')
  )
    return invalid;

  const user = await client.user.findUnique({
    where: { id: userId },
    select: sessionAccountSelect
  });
  if (!user || !isActiveAccount(user)) return { status: 'inactive' } as const;
  if (!isCurrentSession(claims, user.sessionVersion)) return invalid;
  return {
    status: 'valid',
    claims,
    userId,
    sessionVersion: user.sessionVersion
  } as const;
}
