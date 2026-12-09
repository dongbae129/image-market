ALTER TABLE "Product" ADD COLUMN "moderationHiddenAt" TIMESTAMP(3);
ALTER TABLE "Board" ADD COLUMN "moderationHiddenAt" TIMESTAMP(3);
ALTER TABLE "Chat"
  ADD COLUMN "moderationHiddenAt" TIMESTAMP(3),
  ADD COLUMN "authorDeletedAt" TIMESTAMP(3);
ALTER TABLE "BoardChat"
  ADD COLUMN "moderationHiddenAt" TIMESTAMP(3),
  ADD COLUMN "authorDeletedAt" TIMESTAMP(3);

CREATE TYPE "ModerationTargetType" AS ENUM ('PRODUCT', 'BOARD', 'PRODUCT_COMMENT', 'BOARD_COMMENT');
CREATE TYPE "ModerationReportStatus" AS ENUM ('PENDING', 'RESOLVED');
CREATE TYPE "ModerationOutcome" AS ENUM ('DISMISS', 'HIDE', 'RESTORE');

CREATE TABLE "ModerationReport" (
  "id" SERIAL NOT NULL,
  "reporterId" INTEGER NOT NULL,
  "targetType" "ModerationTargetType" NOT NULL,
  "targetId" INTEGER NOT NULL,
  "targetParentId" INTEGER,
  "targetAuthorDeleted" BOOLEAN NOT NULL DEFAULT false,
  "reason" TEXT,
  "snapshotTitle" TEXT,
  "snapshotText" TEXT,
  "status" "ModerationReportStatus" NOT NULL DEFAULT 'PENDING',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resolvedAt" TIMESTAMP(3),
  "resolvedById" INTEGER,
  "outcome" "ModerationOutcome",
  "hiddenAt" TIMESTAMP(3),

  CONSTRAINT "ModerationReport_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ModerationReport_resolved_snapshot_check" CHECK (
    "status" = 'PENDING' OR ("snapshotTitle" IS NULL AND "snapshotText" IS NULL)
  )
);

CREATE UNIQUE INDEX "ModerationReport_reporterId_targetType_targetId_key"
  ON "ModerationReport"("reporterId", "targetType", "targetId");
CREATE INDEX "ModerationReport_status_id_idx" ON "ModerationReport"("status", "id");
CREATE INDEX "ModerationReport_targetType_targetId_status_idx"
  ON "ModerationReport"("targetType", "targetId", "status");

ALTER TABLE "ModerationReport" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "ModerationReport" FROM PUBLIC;
REVOKE ALL ON SEQUENCE "ModerationReport_id_seq" FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "ModerationReport" FROM anon;
    REVOKE ALL ON SEQUENCE "ModerationReport_id_seq" FROM anon;
  END IF;

  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "ModerationReport" FROM authenticated;
    REVOKE ALL ON SEQUENCE "ModerationReport_id_seq" FROM authenticated;
  END IF;
END;
$$;
