import { isModerationAdmin } from './moderationAccess';

describe('moderation administrator allowlist', () => {
  const previous = process.env.MODERATION_ADMIN_USER_IDS;

  afterAll(() => {
    if (previous === undefined) {
      delete process.env.MODERATION_ADMIN_USER_IDS;
    } else {
      process.env.MODERATION_ADMIN_USER_IDS = previous;
    }
  });

  it('allows only listed Prisma user IDs', () => {
    process.env.MODERATION_ADMIN_USER_IDS = ' 17, 38 ';

    expect(isModerationAdmin(17)).toBe(true);
    expect(isModerationAdmin(38)).toBe(true);
    expect(isModerationAdmin(1)).toBe(false);
  });

  it.each(['', '17,', '17,1e2', '17,2147483648', '17,-1'])(
    'fails closed for an invalid allowlist (%s)',
    (setting) => {
      process.env.MODERATION_ADMIN_USER_IDS = setting;

      expect(isModerationAdmin(17)).toBe(false);
    }
  );

  it('fails closed when the setting is absent', () => {
    delete process.env.MODERATION_ADMIN_USER_IDS;

    expect(isModerationAdmin(17)).toBe(false);
  });
});
