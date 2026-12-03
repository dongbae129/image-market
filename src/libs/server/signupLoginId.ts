import type { Prisma } from '@prisma/client';
import { getLoginIdDigest } from '@libs/server/userDeletion';

type AccountLookup = Pick<
  Prisma.TransactionClient,
  'localUser' | 'userLoginIdReservation'
>;

export async function isSignupLoginIdAvailable(
  db: AccountLookup,
  userId: string,
  digest = getLoginIdDigest(userId)
) {
  const [existing, reserved] = await Promise.all([
    db.localUser.findFirst({ where: { memId: userId }, select: { id: true } }),
    db.userLoginIdReservation.findUnique({
      where: { digest },
      select: { id: true }
    })
  ]);
  return !existing && !reserved;
}
