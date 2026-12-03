import jwt from 'jsonwebtoken';
import { v4 as uuidv4 } from 'uuid';

const globalForSession = globalThis as unknown as {
  sessionDB: Map<string, string> | undefined;
};

export const sessionDB =
  globalForSession.sessionDB ?? new Map<string, string>();
globalForSession.sessionDB = sessionDB;

export function generateAndSaveTokens(userId: string, sessionVersion: number) {
  const familyId = uuidv4();
  const jti = uuidv4();
  const accessToken = jwt.sign(
    { userId, sessionVersion },
    process.env.ACCESS_TOKEN_SECRET,
    { expiresIn: '15m' }
  );
  const refreshToken = jwt.sign(
    { userId, sessionVersion, familyId, jti, refreshIssuer: 'app' },
    process.env.REFRESH_TOKEN_SECRET,
    { expiresIn: '14d' }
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
