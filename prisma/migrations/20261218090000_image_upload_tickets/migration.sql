CREATE TABLE "ImageUploadTicket" (
  "tempKey" TEXT PRIMARY KEY,
  "userId" INTEGER NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "ImageUploadTicket_userId_expiresAt_idx" ON "ImageUploadTicket" ("userId", "expiresAt");
ALTER TABLE "ImageUploadTicket" ENABLE ROW LEVEL SECURITY;
