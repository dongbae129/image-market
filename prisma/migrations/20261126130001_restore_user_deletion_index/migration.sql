-- Restore the lifecycle index in databases that ran the legacy drop
-- after creating the lifecycle columns and index.
CREATE INDEX IF NOT EXISTS "User_deletionStatus_deletionScheduledAt_idx"
  ON "User" ("deletionStatus", "deletionScheduledAt");
