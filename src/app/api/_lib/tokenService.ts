import jwt from 'jsonwebtoken';
import { v4 as uuidv4 } from 'uuid';

import type { RefreshClaims } from '@libs/server/sessionVersion';
import { sessionStore, type RotationState } from './sessionStore';

export const ACCESS_TOKEN_SECONDS = 15 * 60;
export const REFRESH_TOKEN_SECONDS = 14 * 24 * 60 * 60;

function issueTokens(userId: string, sessionVersion: number, familyId: string) {
  const session = {
    userId,
    sessionVersion,
    familyId,
    jti: uuidv4(),
    exp: Math.floor(Date.now() / 1000) + REFRESH_TOKEN_SECONDS
  };
  const accessToken = jwt.sign(
    { userId, sessionVersion },
    process.env.ACCESS_TOKEN_SECRET,
    { expiresIn: ACCESS_TOKEN_SECONDS }
  );
  const refreshToken = jwt.sign(
    { ...session, refreshIssuer: 'app' },
    process.env.REFRESH_TOKEN_SECRET
  );
  return { session, tokens: { accessToken, refreshToken } };
}

export async function generateAndSaveTokens(
  userId: string,
  sessionVersion: number
) {
  const { session, tokens } = issueTokens(userId, sessionVersion, uuidv4());
  await sessionStore.create(session);
  return tokens;
}

export type RotationResult =
  | { status: 'rotated'; tokens: { accessToken: string; refreshToken: string } }
  | { status: Exclude<RotationState, 'rotated'> | 'unavailable' };

export function refreshSessionFromClaims(
  userId: string,
  sessionVersion: number,
  { familyId, jti, exp }: RefreshClaims
) {
  if (
    typeof familyId !== 'string' ||
    !familyId ||
    typeof jti !== 'string' ||
    !jti ||
    typeof exp !== 'number' ||
    !Number.isSafeInteger(exp)
  )
    return null;
  return { userId, sessionVersion, familyId, jti, exp };
}

export async function rotateRefreshSession(
  userId: string,
  sessionVersion: number,
  claims: RefreshClaims
): Promise<RotationResult> {
  const current = refreshSessionFromClaims(userId, sessionVersion, claims);
  if (!current) return { status: 'invalid' };

  try {
    // Sign first so a signing failure cannot consume the current token.
    const { session, tokens } = issueTokens(
      userId,
      sessionVersion,
      current.familyId
    );
    const status = await sessionStore.rotate(current, session);
    return status === 'rotated' ? { status, tokens } : { status };
  } catch {
    return { status: 'unavailable' };
  }
}

export function revokeRefreshFamily(familyId: string) {
  return sessionStore.revoke(familyId);
}
