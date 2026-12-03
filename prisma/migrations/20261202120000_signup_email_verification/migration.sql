CREATE TABLE "SignupEmailVerification" (
    "email" TEXT NOT NULL,
    "browserHash" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "sendCount" INTEGER NOT NULL DEFAULT 1,
    "windowStartAt" TIMESTAMP(3) NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "verifiedAt" TIMESTAMP(3),
    CONSTRAINT "SignupEmailVerification_pkey" PRIMARY KEY ("email")
);

CREATE INDEX "SignupEmailVerification_expiresAt_idx"
ON "SignupEmailVerification"("expiresAt");
