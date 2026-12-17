import { cache } from 'react';
import { redirect } from 'next/navigation';
import { checkActiveSession } from '@libs/server/userAccount';
import { isModerationAdmin } from '@libs/server/moderationAccess';

export const adminId = cache(async () => {
  const auth = await checkActiveSession();
  if (auth.checkError || !auth.userId) redirect('/signin');
  const id = Number(auth.userId);
  return (await isModerationAdmin(id)) ? id : null;
});

export type SearchParams = Promise<
  Record<string, string | string[] | undefined>
>;
