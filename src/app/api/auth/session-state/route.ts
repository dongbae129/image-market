import { authReply, requireBff } from '@app/api/_lib/authBackend';
import { readSessionAccount } from '@app/api/_lib/sessionAccount';
import { sessionStore } from '@app/api/_lib/sessionStore';
import { refreshSessionFromClaims } from '@app/api/_lib/tokenService';

export async function POST(request: Request) {
  const denied = requireBff(request);
  if (denied) return denied;

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object')
    return authReply({ active: false }, 400);

  try {
    // An access JWT can outlive logout. Never let it mask a revoked family.
    const hasRefresh = body.refreshToken !== undefined;
    const account = hasRefresh
      ? await readSessionAccount(body.refreshToken, 'refresh')
      : await readSessionAccount(body.accessToken, 'access');
    if (account.status !== 'valid') return authReply({ active: false }, 401);
    if (hasRefresh) {
      const session = refreshSessionFromClaims(
        String(account.userId),
        account.sessionVersion,
        account.claims
      );
      if (!session) return authReply({ active: false }, 401);
      const status = await sessionStore.check(session);
      if (status === 'duplicate') return authReply({ active: false }, 409);
      if (status !== 'active') return authReply({ active: false }, 401);
    }
    return authReply({ active: true }, 200);
  } catch {
    return authReply({ code: 'unavailable' }, 503);
  }
}
