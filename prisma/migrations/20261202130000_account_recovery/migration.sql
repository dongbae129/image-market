CREATE TABLE "AccountRecoveryRequest" (
    "userId" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL,
    "tokenHash" TEXT,
    "passwordFingerprint" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AccountRecoveryRequest_pkey" PRIMARY KEY ("userId", "kind"),
    CONSTRAINT "AccountRecoveryRequest_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "AccountRecoveryRequest_tokenHash_key"
ON "AccountRecoveryRequest"("tokenHash");

ALTER TABLE "AccountRecoveryRequest" ENABLE ROW LEVEL SECURITY;
