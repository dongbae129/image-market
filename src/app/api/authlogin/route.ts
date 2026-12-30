import bcrypt from 'bcrypt';
import { authReply as reply, requireBff } from '@app/api/_lib/authBackend';
import { loginCredentials } from '@app/api/_lib/loginContract';
import {
  ACCESS_TOKEN_SECONDS,
  REFRESH_TOKEN_SECONDS,
  generateAndSaveTokens
} from '@app/api/_lib/tokenService';
import { findLocalLoginAccount } from '@libs/server/sessionVersion';
import { createDeletionLoginChallenge } from '@libs/server/userDeletion';

export async function POST(request: Request) {
  const denied = requireBff(request);
  if (denied) return denied;

  const input = loginCredentials.safeParse(
    await request.json().catch(() => null)
  );
  if (!input.success) return reply({ code: 'INVALID_INPUT' }, 400);

  try {
    const { userId, password } = input.data;
    const account = await findLocalLoginAccount(userId);
    if (!account?.user || !(await bcrypt.compare(password, account.password))) {
      return reply({ code: 'INVALID_CREDENTIALS' }, 401);
    }

    const user = account.user;
    if (
      user.deletionStatus === 'PENDING' &&
      user.deletionRequestedAt &&
      !user.deletedAt
    ) {
      return reply(
        {
          pendingDeletion: true,
          deletionRequestedAt: user.deletionRequestedAt.toISOString(),
          deletionScheduledAt: user.deletionScheduledAt?.toISOString() ?? null,
          deletionExpired: Boolean(
            user.deletionScheduledAt &&
              user.deletionScheduledAt.getTime() <= Date.now()
          ),
          decisionToken: createDeletionLoginChallenge(
            user.id,
            user.deletionRequestedAt
          )
        },
        423
      );
    }
    if (user.delete || user.deletionStatus !== 'ACTIVE' || user.deletedAt) {
      return reply({ code: 'ACCOUNT_DELETED' }, 403);
    }

    const tokens = await generateAndSaveTokens(
      String(user.id),
      user.sessionVersion
    );
    return reply(
      {
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        acEx: ACCESS_TOKEN_SECONDS,
        reEx: REFRESH_TOKEN_SECONDS
      },
      200
    );
  } catch {
    return reply({ code: 'UNAVAILABLE' }, 503);
  }
}
