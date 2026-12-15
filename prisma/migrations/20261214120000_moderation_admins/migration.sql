BEGIN;

CREATE TABLE "ModerationAdmin" (
  "userId" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ModerationAdmin_pkey" PRIMARY KEY ("userId"),
  CONSTRAINT "ModerationAdmin_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

ALTER TABLE "ModerationAdmin" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "ModerationAdmin" FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "ModerationAdmin" FROM anon;
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "ModerationAdmin" FROM authenticated;
  END IF;
END;
$$;

COMMIT;
