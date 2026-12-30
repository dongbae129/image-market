import { postAuthBackend } from './authBackend';

type RestoreResult =
  | { status: 200; accessToken: string; refreshToken: string }
  | { status: 401 | 409 | 423 | 503 };

// Only explicit session failures should trigger a sign-in. An unexpected
// response (including an upstream authentication error) is an outage.
export async function restoreSession(
  refreshToken: string
): Promise<RestoreResult> {
  const response = await postAuthBackend('/api/user/restore', { refreshToken });
  if (response.status === 409) return { status: 409 };
  const data = await response.json();
  if (response.status === 401 && data?.code === 'INVALID_SESSION')
    return { status: 401 };
  if (response.status === 423 && data?.code === 'INACTIVE_ACCOUNT')
    return { status: 423 };
  if (
    response.status === 200 &&
    typeof data?.accessToken === 'string' &&
    typeof data.newRefreshToken === 'string'
  )
    return {
      status: 200,
      accessToken: data.accessToken,
      refreshToken: data.newRefreshToken
    };
  return { status: 503 };
}
