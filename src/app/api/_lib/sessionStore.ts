// exp uses JWT seconds. The store clock and duplicate window use milliseconds.
export type RefreshSession = {
  familyId: string;
  userId: string;
  sessionVersion: number;
  jti: string;
  exp: number;
};

export type SessionState =
  | 'active'
  | 'missing'
  | 'invalid'
  | 'expired'
  | 'revoked'
  | 'duplicate'
  | 'reused';

export type RotationState = 'rotated' | Exclude<SessionState, 'active'>;

// A storage failure rejects the operation. Only rotate may consume a jti.
export interface SessionStore {
  create(session: RefreshSession): Promise<void>;
  check(session: RefreshSession): Promise<SessionState>;
  rotate(
    session: RefreshSession,
    next: Pick<RefreshSession, 'jti' | 'exp'>
  ): Promise<RotationState>;
  revoke(familyId: string): Promise<void>;
}

const duplicateWindowMs = 15_000;

type Family = RefreshSession & {
  revoked: boolean;
  consumed: Map<string, number>;
};

export function createMapSessionStore(now = () => Date.now()): SessionStore {
  const families = new Map<string, Family>();
  let nextSweep = 0;

  function state(
    session: RefreshSession,
    family: Family | undefined,
    at: number
  ): SessionState {
    if (session.exp * 1000 <= at) return 'expired';
    if (!family) return 'missing';
    if (family.exp * 1000 <= at) return 'expired';
    if (
      family.userId !== session.userId ||
      family.sessionVersion !== session.sessionVersion
    )
      return 'invalid';
    if (family.revoked) return 'revoked';
    if (family.jti === session.jti) return 'active';
    return (family.consumed.get(session.jti) ?? 0) > at
      ? 'duplicate'
      : 'reused';
  }

  return {
    async create(session) {
      const at = now();
      if (at >= nextSweep) {
        families.forEach((family, id) => {
          if (family.exp * 1000 <= at) families.delete(id);
        });
        nextSweep = at + 60_000;
      }
      if (families.has(session.familyId) || session.exp * 1000 <= at)
        throw new Error('Cannot create refresh session');
      families.set(session.familyId, {
        ...session,
        revoked: false,
        consumed: new Map()
      });
    },

    async check(session) {
      return state(session, families.get(session.familyId), now());
    },

    async rotate(session, next) {
      // No await between comparison and replacement. A7 must do both in the store.
      const at = now();
      const family = families.get(session.familyId);
      const result = state(session, family, at);
      if (result === 'reused' && family) family.revoked = true;
      if (result !== 'active') return result;
      if (!family || next.jti === family.jti || next.exp * 1000 <= at)
        return 'invalid';

      family.consumed.forEach((until, id) => {
        if (until <= at) family.consumed.delete(id);
      });
      family.consumed.set(family.jti, at + duplicateWindowMs);
      family.jti = next.jti;
      family.exp = next.exp;
      return 'rotated';
    },

    async revoke(familyId) {
      // Keep a marker until expiry so legacy Express cookies stay local.
      const family = families.get(familyId);
      if (family) family.revoked = true;
    }
  };
}

const shared = globalThis as typeof globalThis & {
  refreshSessionStore?: SessionStore;
};
export const sessionStore: SessionStore = (shared.refreshSessionStore ??=
  createMapSessionStore());
