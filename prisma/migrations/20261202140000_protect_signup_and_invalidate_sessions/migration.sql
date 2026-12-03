ALTER TABLE "SignupEmailVerification" ENABLE ROW LEVEL SECURITY;

CREATE TABLE "UserRefreshSession" (
    "familyId" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,
    "jti" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "UserRefreshSession_pkey" PRIMARY KEY ("familyId"),
    CONSTRAINT "UserRefreshSession_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "UserRefreshSession_userId_idx" ON "UserRefreshSession"("userId");
CREATE INDEX "UserRefreshSession_expiresAt_idx" ON "UserRefreshSession"("expiresAt");
ALTER TABLE "UserRefreshSession" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "SignupEmailVerification", "AccountRecoveryRequest", "UserRefreshSession" FROM PUBLIC;

DO $$
DECLARE
  role_name text;
BEGIN
  FOR role_name IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated')
  LOOP
    EXECUTE format(
      'REVOKE ALL ON TABLE "SignupEmailVerification", "AccountRecoveryRequest", "UserRefreshSession" FROM %I',
      role_name
    );
  END LOOP;
END;
$$;

ALTER TABLE "User" ADD COLUMN "sessionVersion" INTEGER NOT NULL DEFAULT 0;
