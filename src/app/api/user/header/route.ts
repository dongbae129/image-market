import { checkAuth } from '@libs/server/auth';
import client from '@libs/server/client';
import {
  isActiveSessionAccount,
  sessionAccountSelect
} from '@libs/server/userAccount';

export async function GET() {
  const auth = await checkAuth();
  if (auth.checkError) return Response.json({ ok: false }, { status: 401 });

  const user = await client.user.findUnique({
    where: { id: Number(auth.userId) },
    select: { id: true, image: true, ...sessionAccountSelect }
  });
  if (!isActiveSessionAccount(user, auth.sessionVersion)) {
    return Response.json({ ok: false }, { status: 401 });
  }

  return Response.json(
    { ok: true, user: { id: user.id, image: user.image } },
    { headers: { 'Cache-Control': 'private, no-store' } }
  );
}
