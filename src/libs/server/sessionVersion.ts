import client from '@libs/server/client';

export type SessionClaims = {
  purpose?: unknown;
  sessionVersion?: unknown;
  refreshIssuer?: unknown;
};

export function isCurrentSession(
  claims: SessionClaims,
  currentVersion: number
) {
  return (
    claims.purpose === undefined &&
    (claims.sessionVersion === undefined ? 0 : claims.sessionVersion) ===
      currentVersion
  );
}

export function findLocalLoginAccount(userId: string) {
  return client.$transaction(
    (tx) =>
      tx.localUser.findFirst({
        where: { memId: userId },
        include: { user: true }
      }),
    { isolationLevel: 'RepeatableRead' }
  );
}
