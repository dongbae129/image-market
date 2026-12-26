import jwt from 'jsonwebtoken';
import { v4 as uuidv4 } from 'uuid';

const globalForSession = globalThis as unknown as {
  sessionDB: Map<string, string> | undefined;
};

export const sessionDB =
  globalForSession.sessionDB ?? new Map<string, string>();
globalForSession.sessionDB = sessionDB;

export const ACCESS_TOKEN_SECONDS = 15 * 60;
export const REFRESH_TOKEN_SECONDS = 14 * 24 * 60 * 60;

export function generateAndSaveTokens(userId: string, sessionVersion: number) {
  const familyId = uuidv4();
  const jti = uuidv4();
  const accessToken = jwt.sign(
    { userId, sessionVersion },
    process.env.ACCESS_TOKEN_SECRET,
    { expiresIn: ACCESS_TOKEN_SECONDS }
  );
  const refreshToken = jwt.sign(
    { userId, sessionVersion, familyId, jti, refreshIssuer: 'app' },
    process.env.REFRESH_TOKEN_SECRET,
    { expiresIn: REFRESH_TOKEN_SECONDS }
  );
  sessionDB.set(familyId, jti);
  return { accessToken, refreshToken };
}

export function rotateRefreshSession(
  userId: string,
  sessionVersion: number,
  familyId: unknown,
  jti: unknown
) {
  if (typeof familyId !== 'string' || typeof jti !== 'string') return null;
  const latestJti = sessionDB.get(familyId);
  if (!latestJti) return null;
  sessionDB.delete(familyId);
  return latestJti === jti
    ? generateAndSaveTokens(userId, sessionVersion)
    : null;
}

export function revokeRefreshFamily(familyId: string) {
  sessionDB.delete(familyId);
}
