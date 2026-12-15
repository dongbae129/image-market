BEGIN;

ALTER TABLE "ModerationAdmin" ADD COLUMN "id" SERIAL NOT NULL;
CREATE UNIQUE INDEX "ModerationAdmin_userId_key" ON "ModerationAdmin"("userId");
ALTER TABLE "ModerationAdmin"
  DROP CONSTRAINT "ModerationAdmin_pkey",
  ADD CONSTRAINT "ModerationAdmin_pkey" PRIMARY KEY ("id");

REVOKE ALL ON SEQUENCE "ModerationAdmin_id_seq" FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON SEQUENCE "ModerationAdmin_id_seq" FROM anon;
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON SEQUENCE "ModerationAdmin_id_seq" FROM authenticated;
  END IF;
END;
$$;

COMMIT;
