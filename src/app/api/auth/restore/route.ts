import { authReply } from '@app/api/_lib/authBackend';
import { writeAuthCookies } from '@app/api/_lib/authCookies';
import { restoreSession } from '@app/api/_lib/restoreSession';
import type { NextRequest } from 'next/server';

function unavailable() {
  return authReply({ success: false, code: 'unavailable' }, 503);
}

export async function POST(request: NextRequest) {
  const refreshToken = request.cookies.get('refreshToken')?.value;
  if (!refreshToken) return authReply({ success: false }, 401);

  try {
    const result = await restoreSession(refreshToken);
    // A delayed rejection must never expire cookies installed by another tab.
    if (result.status === 409)
      return authReply({ success: false, code: 'duplicate' }, 409);
    if (result.status === 503) return unavailable();
    if (result.status !== 200)
      return authReply({ success: false }, result.status);

    const response = authReply({ success: true }, 200);
    writeAuthCookies(response.cookies, result.accessToken, result.refreshToken);
    return response;
  } catch {
    return unavailable();
  }
}
