import client from '@libs/server/client';
import { isModerationAdmin } from './moderationAccess';

jest.mock('@libs/server/client', () => ({
  __esModule: true,
  default: { moderationAdmin: { findUnique: jest.fn() } }
}));

beforeEach(() => jest.clearAllMocks());

test('reads current moderator grants from the database', async () => {
  const findGrant = jest.mocked(client.moderationAdmin.findUnique);
  findGrant.mockResolvedValueOnce({ id: 1, userId: 17, createdAt: new Date(0) });
  findGrant.mockResolvedValueOnce(null);

  await expect(isModerationAdmin(17)).resolves.toBe(true);
  await expect(isModerationAdmin(17)).resolves.toBe(false);
  expect(findGrant).toHaveBeenCalledWith({
    where: { userId: 17 },
    select: { userId: true }
  });
});

test.each([0, -1, 1.5, 2_147_483_648])(
  'rejects invalid user ID %s before querying the database',
  async (id) => {
    await expect(isModerationAdmin(id)).resolves.toBe(false);
    expect(client.moderationAdmin.findUnique).not.toHaveBeenCalled();
  }
);
