import { User } from '@prisma/client';
import { cookies } from 'next/headers';

interface UserResponse {
  ok: boolean;
  auth?: {
    checkError: boolean;
  };
  status?: number;
  user?: User | null;
  message?: string;
}
export interface RestoreResponse {
  ok: boolean;
  accessToken?: string; // Restore 응답에만 accessToken이 존재함
  message?: string;
  auth?: {
    checkError: boolean;
  };
}
export const getUserServer = async (): Promise<UserResponse | null> => {
  const token = await cookies();
  const accessToken = token.get('accessToken')?.value;
  const refreshToken = token.get('refreshToken')?.value;
  if (!accessToken) {
    if (refreshToken) throw new Error('Session restoration is pending');
    return null;
  }

  const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/api/user`, {
    cache: 'no-store',
    headers: { Authorization: `Bearer ${accessToken}` }
  });
  if (res.ok) return res.json();

  if ([403, 404, 423].includes(res.status)) return null;
  if (res.status === 401 && !refreshToken) return null;
  throw new Error(`Unable to resolve the session (${res.status})`);
};
