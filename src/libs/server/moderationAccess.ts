import client from '@libs/server/client';

const maxPrismaId = 2_147_483_647;

export function isModerationId(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value > 0 &&
    value <= maxPrismaId
  );
}

export function parseModerationId(value: string): number | null {
  const id = Number(value);
  return /^[1-9]\d*$/.test(value) && isModerationId(id) ? id : null;
}

export async function isModerationAdmin(userId: number): Promise<boolean> {
  if (!isModerationId(userId)) return false;
  const record = await client.moderationAdmin.findUnique({
    where: { userId },
    select: { userId: true }
  });
  return record !== null;
}
