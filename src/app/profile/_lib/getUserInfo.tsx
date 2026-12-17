import type { User } from '@prisma/client';
import { cookies } from 'next/headers';

export type ProfileResponse =
  | { ok: false }
  | {
      ok: true;
      user: Pick<User, 'id' | 'name' | 'image' | 'followed' | 'following'> &
        Partial<Pick<User, 'email'>>;
    };

export const getUserInfo = async (userId: string) => {
  const accessToken = (await cookies()).get('accessToken')?.value;
  const res = await fetch(
    `${process.env.NEXT_PUBLIC_API_URL}/api/user/${userId}`,
    accessToken
      ? {
          headers: { Authorization: `Bearer ${accessToken}` },
          cache: 'no-store'
        }
      : { next: { tags: ['userInfo', userId] } }
  );
  if (!res.ok && res.status !== 404) throw new Error('Failed to load profile');
  return (await res.json()) as ProfileResponse;
};
