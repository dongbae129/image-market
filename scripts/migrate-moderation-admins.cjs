const { loadEnvConfig } = require('@next/env');
const { PrismaClient } = require('@prisma/client');

loadEnvConfig(process.cwd(), process.env.NODE_ENV !== 'production');

async function migrateModerationAdmins() {
  const configured = process.env.MODERATION_ADMIN_USER_IDS?.split(',').map(
    (id) => id.trim()
  );
  if (
    !configured?.length ||
    !configured.every(
      (id) => /^[1-9]\d*$/.test(id) && Number(id) <= 2_147_483_647
    )
  ) {
    throw new Error('MODERATION_ADMIN_USER_IDS must contain valid user IDs.');
  }
  const userIds = [...new Set(configured.map(Number))];
  const prisma = new PrismaClient({ datasourceUrl: process.env.DIRECT_URL });

  try {
    const count = await prisma.$transaction(async (tx) => {
      const activeUsers = await tx.user.count({
        where: {
          id: { in: userIds },
          delete: false,
          deletionStatus: 'ACTIVE',
          deletedAt: null
        }
      });
      if (activeUsers !== userIds.length) return null;

      await tx.moderationAdmin.createMany({
        data: userIds.map((userId) => ({ userId })),
        skipDuplicates: true
      });
      return tx.moderationAdmin.count({ where: { userId: { in: userIds } } });
    });
    if (count !== userIds.length) {
      throw new Error('At least one configured administrator is unavailable.');
    }
    console.log(
      `Confirmed ${count} moderation administrator(s) in the database.`
    );
  } finally {
    await prisma.$disconnect();
  }
}

migrateModerationAdmins().catch((error) => {
  const message =
    error.constructor === Error
      ? error.message
      : `Database operation failed (${error.code ?? error.name}).`;
  console.error(message);
  process.exitCode = 1;
});
