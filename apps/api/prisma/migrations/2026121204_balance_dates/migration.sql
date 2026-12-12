-- Historical recording timestamps are unknown until the next explicit correction.
ALTER TABLE "AccountSnapshot" ADD COLUMN "recordedAt" TIMESTAMP(3);
ALTER TABLE "RecurringCashflow" ADD COLUMN "includedThroughMonth" TEXT;
