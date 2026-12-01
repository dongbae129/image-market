ALTER TABLE "User"
ADD COLUMN "deletionStatus" TEXT NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN "deletionRequestedAt" TIMESTAMP(3),
ADD COLUMN "deletionScheduledAt" TIMESTAMP(3),
ADD COLUMN "deletionCoinSnapshot" INTEGER,
ADD COLUMN "deletionCouponSnapshot" INTEGER,
ADD COLUMN "deletionProductSnapshot" JSONB,
ADD COLUMN "deletedAt" TIMESTAMP(3);

CREATE INDEX "User_deletionStatus_deletionScheduledAt_idx"
ON "User"("deletionStatus", "deletionScheduledAt");

ALTER TABLE "PayDetail"
ADD COLUMN "createdAt" TIMESTAMP(3);

ALTER TABLE "PayDetail"
ALTER COLUMN "userId" DROP NOT NULL;

ALTER TABLE "PayDetail"
DROP CONSTRAINT "PayDetail_userId_fkey";

ALTER TABLE "PayDetail"
ADD CONSTRAINT "PayDetail_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "EmailChangeRequest" (
    "id" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,
    "email" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmailChangeRequest_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "EmailChangeRequest_email_key"
ON "EmailChangeRequest"("email");

CREATE UNIQUE INDEX "EmailChangeRequest_tokenHash_key"
ON "EmailChangeRequest"("tokenHash");

CREATE INDEX "EmailChangeRequest_userId_expiresAt_idx"
ON "EmailChangeRequest"("userId", "expiresAt");

ALTER TABLE "EmailChangeRequest"
ADD CONSTRAINT "EmailChangeRequest_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "UserLoginIdReservation" (
    "id" SERIAL NOT NULL,
    "digest" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserLoginIdReservation_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "UserLoginIdReservation_digest_key"
ON "UserLoginIdReservation"("digest");

CREATE TABLE "UserDeletionJob" (
    "id" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,
    "provider" TEXT,
    "providerUserId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserDeletionJob_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "UserDeletionJob_userId_key"
ON "UserDeletionJob"("userId");

CREATE INDEX "UserDeletionJob_status_updatedAt_idx"
ON "UserDeletionJob"("status", "updatedAt");

ALTER TABLE "UserDeletionJob"
ADD CONSTRAINT "UserDeletionJob_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;
