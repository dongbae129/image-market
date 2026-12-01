ALTER TABLE "User"
  ADD COLUMN "avatarSource" TEXT NOT NULL DEFAULT 'AUTO',
  ADD COLUMN "profileImageKey" TEXT,
  ADD COLUMN "avatarRevision" INTEGER NOT NULL DEFAULT 0,
  ALTER COLUMN "image" SET DEFAULT '/localimages/default-avatar.svg';

UPDATE "User"
SET "image" = '/localimages/default-avatar.svg'
WHERE "image" IS NULL
  AND "deletionStatus" = 'ACTIVE'
  AND NOT "delete"
  AND "deletedAt" IS NULL;

CREATE TABLE "UserAvatarJob" (
  "id" TEXT NOT NULL,
  "userId" INTEGER NOT NULL,
  "revision" INTEGER NOT NULL,
  "tempKey" TEXT NOT NULL,
  "outputKey" TEXT NOT NULL,
  "previousKey" TEXT,
  "status" TEXT NOT NULL DEFAULT 'CREATED',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "lastError" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "UserAvatarJob_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "UserAvatarJob_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "UserAvatarJob_tempKey_key" ON "UserAvatarJob"("tempKey");
CREATE UNIQUE INDEX "UserAvatarJob_outputKey_key" ON "UserAvatarJob"("outputKey");
CREATE UNIQUE INDEX "UserAvatarJob_userId_revision_key" ON "UserAvatarJob"("userId", "revision");
CREATE INDEX "UserAvatarJob_userId_status_idx" ON "UserAvatarJob"("userId", "status");
CREATE INDEX "UserAvatarJob_status_updatedAt_idx" ON "UserAvatarJob"("status", "updatedAt");

REVOKE ALL ON "UserAvatarJob" FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE ON "UserAvatarJob" TO service_role;
GRANT INSERT ON "StorageCleanupJob" TO service_role;

CREATE FUNCTION public.finish_user_avatar_job(
  p_job_id text,
  p_image_url text,
  p_error text DEFAULT NULL
) RETURNS text
LANGUAGE plpgsql SET search_path = public
AS $$
DECLARE
  job "UserAvatarJob"%ROWTYPE;
  account "User"%ROWTYPE;
  next_status text;
BEGIN
  SELECT * INTO job FROM "UserAvatarJob" WHERE "id" = p_job_id;
  IF NOT FOUND THEN RETURN 'MISSING'; END IF;

  SELECT * INTO account FROM "User" WHERE "id" = job."userId" FOR UPDATE;
  IF NOT FOUND THEN RETURN 'MISSING'; END IF;
  SELECT * INTO job FROM "UserAvatarJob" WHERE "id" = p_job_id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'MISSING'; END IF;
  IF job."status" NOT IN ('PENDING', 'QUEUED') THEN RETURN job."status"; END IF;

  IF account."delete" OR account."deletedAt" IS NOT NULL
     OR account."deletionStatus" <> 'ACTIVE'
     OR account."avatarRevision" <> job."revision" THEN
    next_status := 'CANCELLED';
  ELSIF p_error IS NOT NULL THEN
    next_status := 'FAILED';
  ELSE
    next_status := 'COMPLETED';
    UPDATE "User"
      SET "image" = p_image_url, "avatarSource" = 'CUSTOM',
          "profileImageKey" = job."outputKey", "updatedAt" = CURRENT_TIMESTAMP
      WHERE "id" = account."id";
  END IF;

  UPDATE "UserAvatarJob"
    SET "status" = next_status, "lastError" = left(p_error, 1000),
        "updatedAt" = CURRENT_TIMESTAMP
    WHERE "id" = p_job_id;

  INSERT INTO "StorageCleanupJob" ("id", "payload", "updatedAt")
  VALUES (
    'avatar-' || job."id",
    jsonb_build_object(
      'baseKeys', '[]'::jsonb,
      'temporaryKeys', jsonb_build_array(job."tempKey"),
      'profileKeys', CASE
        WHEN next_status <> 'COMPLETED' THEN jsonb_build_array(job."outputKey")
        WHEN job."previousKey" IS NOT NULL THEN jsonb_build_array(job."previousKey")
        ELSE '[]'::jsonb
      END
    ),
    CURRENT_TIMESTAMP
  )
  ON CONFLICT ("id") DO NOTHING;
  RETURN next_status;
END;
$$;

REVOKE ALL ON FUNCTION public.finish_user_avatar_job(text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finish_user_avatar_job(text, text, text)
  TO service_role;
