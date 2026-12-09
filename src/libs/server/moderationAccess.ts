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

export function isModerationAdmin(userId: number): boolean {
  const ids = process.env.MODERATION_ADMIN_USER_IDS?.split(',').map((id) =>
    parseModerationId(id.trim())
  );
  return !!ids && ids.every((id) => id !== null) && ids.includes(userId);
}
