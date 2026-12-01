-- The next migration is already recorded in some databases. Keep its SQL
-- intact and prepare its prerequisite only when it will run next.
DO $$
DECLARE
  legacy_applied boolean := false;
BEGIN
  IF to_regclass(format('%I.%I', current_schema(), '_prisma_migrations')) IS NOT NULL THEN
    EXECUTE format(
      'SELECT EXISTS (
        SELECT 1 FROM %I."_prisma_migrations"
        WHERE migration_name = $1 AND finished_at IS NOT NULL AND rolled_back_at IS NULL
      )',
      current_schema()
    ) INTO legacy_applied USING '20261126075922_user_modify_delete';
  END IF;

  IF NOT legacy_applied THEN
    -- On clean replay the lifecycle columns are added later. This temporary
    -- index supplies the name required by the next migration's DROP INDEX.
    CREATE INDEX IF NOT EXISTS "User_deletionStatus_deletionScheduledAt_idx"
      ON "User" ("id");
  END IF;
END;
$$;
