ALTER TABLE "Chat"
  ADD COLUMN "autoHiddenAt" TIMESTAMP(3),
  ADD COLUMN "moderationVersion" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "BoardChat"
  ADD COLUMN "autoHiddenAt" TIMESTAMP(3),
  ADD COLUMN "moderationVersion" INTEGER NOT NULL DEFAULT 0;

CREATE TYPE "CommentReportCategory" AS ENUM ('HARASSMENT', 'HATE', 'THREAT_OR_PRIVACY', 'SPAM_OR_FRAUD', 'OTHER');
CREATE TYPE "ModerationAuditAction" AS ENUM ('AUTO_HIDE', 'REVIEW', 'EVIDENCE_VIEW', 'EVIDENCE_DISCLOSURE', 'WARNING', 'COMMENT_RESTRICTION');
ALTER TYPE "ModerationOutcome" ADD VALUE 'VIOLATION';

ALTER TABLE "ModerationReport"
  DROP CONSTRAINT "ModerationReport_resolved_snapshot_check",
  ADD COLUMN "targetVersion" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "targetAuthorId" INTEGER,
  ADD COLUMN "category" "CommentReportCategory",
  ADD COLUMN "countEligible" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "appealReason" TEXT,
  ADD COLUMN "appealedAt" TIMESTAMP(3),
  ADD COLUMN "appealResolvedAt" TIMESTAMP(3),
  ADD CONSTRAINT "ModerationReport_resolved_snapshot_check" CHECK (
    "targetType" IN ('PRODUCT_COMMENT', 'BOARD_COMMENT') OR "status" = 'PENDING'
    OR ("snapshotTitle" IS NULL AND "snapshotText" IS NULL)
  );

UPDATE "ModerationReport" AS report SET "targetAuthorId" = comment."userId"
FROM "Chat" AS comment WHERE report."targetType" = 'PRODUCT_COMMENT' AND report."targetId" = comment."id";
UPDATE "ModerationReport" AS report SET "targetAuthorId" = comment."userId"
FROM "BoardChat" AS comment WHERE report."targetType" = 'BOARD_COMMENT' AND report."targetId" = comment."id";

DROP INDEX "ModerationReport_reporterId_targetType_targetId_key";
CREATE UNIQUE INDEX "ModerationReport_reporter_target_version_key"
  ON "ModerationReport"("reporterId", "targetType", "targetId", "targetVersion");
CREATE INDEX "ModerationReport_target_version_time_idx"
  ON "ModerationReport"("targetType", "targetId", "targetVersion", "createdAt");
CREATE INDEX "ModerationReport_reporterId_createdAt_idx" ON "ModerationReport"("reporterId", "createdAt");
CREATE INDEX "ModerationReport_targetAuthorId_createdAt_idx" ON "ModerationReport"("targetAuthorId", "createdAt");

CREATE TABLE "ModerationAudit" (
  "id" SERIAL PRIMARY KEY,
  "reportId" INTEGER NOT NULL,
  "adminId" INTEGER,
  "authorId" INTEGER,
  "action" "ModerationAuditAction" NOT NULL,
  "reason" TEXT NOT NULL,
  "restrictedUntil" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "ModerationAudit_reportId_id_idx" ON "ModerationAudit"("reportId", "id");
CREATE INDEX "ModerationAudit_author_restriction_idx" ON "ModerationAudit"("authorId", "action", "restrictedUntil");

ALTER TABLE "ModerationAudit" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "ModerationAudit" FROM PUBLIC;
REVOKE ALL ON SEQUENCE "ModerationAudit_id_seq" FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "ModerationAudit" FROM anon;
    REVOKE ALL ON SEQUENCE "ModerationAudit_id_seq" FROM anon;
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "ModerationAudit" FROM authenticated;
    REVOKE ALL ON SEQUENCE "ModerationAudit_id_seq" FROM authenticated;
  END IF;
END;
$$;
