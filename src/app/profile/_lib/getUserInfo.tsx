import type { User } from '@prisma/client';
import { cookies } from 'next/headers';

type ProfileResponse =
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
  const data: ProfileResponse = await res.json();
  if (!data.ok) return { profile: data };

  const { id, name, image, followed, following, email } = data.user;
  return {
    profile: { ok: true, user: { id, name, image, followed, following } },
    ownerEmail: email
  };
};
