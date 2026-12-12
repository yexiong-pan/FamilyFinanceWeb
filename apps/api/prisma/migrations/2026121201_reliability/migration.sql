-- AlterEnum
ALTER TYPE "UserRole" ADD VALUE 'MEMBER';

-- AlterTable
ALTER TABLE "AuthSession" ADD COLUMN     "client" TEXT NOT NULL DEFAULT 'web',
ADD COLUMN     "scopes" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "FamilyMember" ADD COLUMN     "archivedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Account" ADD COLUMN     "balanceRecordedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "FinanceTransaction" ADD COLUMN     "importJobId" TEXT,
ADD COLUMN     "memberId" TEXT;

-- AlterTable
ALTER TABLE "MortgageMonthlyRepayment" ADD COLUMN     "reversalData" JSONB;

-- AlterTable
ALTER TABLE "MonthlyReview" ADD COLUMN     "revision" INTEGER NOT NULL DEFAULT 0;

-- CreateIndex
CREATE INDEX "FinanceTransaction_familyId_date_idx" ON "FinanceTransaction"("familyId", "date");

-- CreateIndex
CREATE INDEX "FinanceTransaction_importJobId_idx" ON "FinanceTransaction"("importJobId");

-- AddForeignKey
ALTER TABLE "FinanceTransaction" ADD CONSTRAINT "FinanceTransaction_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "FamilyMember"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceTransaction" ADD CONSTRAINT "FinanceTransaction_importJobId_fkey" FOREIGN KEY ("importJobId") REFERENCES "ImportJob"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Only exact, unique family/name matches are eligible. Keep the historical display name.
UPDATE "FinanceTransaction" t SET "memberId" = m.id
FROM "FamilyMember" m WHERE m."familyId" = t."familyId" AND m.name = t."memberName";

-- The dashboard and monthly close may be modified through imports, direct edits,
-- category updates or maintenance jobs. Invalidate both sides in the writing transaction.
CREATE FUNCTION invalidate_cashflow_month() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND
    (OLD.date, OLD.kind, OLD.amount, OLD."categoryId", OLD."categoryName", OLD."memberName", OLD."deletedAt", OLD.note, OLD."accountId")
    IS NOT DISTINCT FROM
    (NEW.date, NEW.kind, NEW.amount, NEW."categoryId", NEW."categoryName", NEW."memberName", NEW."deletedAt", NEW.note, NEW."accountId")
  THEN RETURN NULL; END IF;
  IF TG_OP <> 'INSERT' AND OLD.kind IN ('income','expense') THEN
    UPDATE "MonthlyReview" SET
      "incomeConfirmedAt" = CASE WHEN OLD.kind = 'income' THEN NULL ELSE "incomeConfirmedAt" END,
      "spendingConfirmedAt" = CASE WHEN OLD.kind = 'expense' THEN NULL ELSE "spendingConfirmedAt" END,
      "reviewCompletedAt" = NULL, revision = revision + 1, "updatedAt" = CURRENT_TIMESTAMP AT TIME ZONE 'UTC'
    WHERE "familyId" = OLD."familyId" AND month = to_char(OLD.date, 'YYYY-MM');
  END IF;
  IF TG_OP <> 'DELETE' AND NEW.kind IN ('income','expense') AND
    (TG_OP = 'INSERT' OR OLD.kind <> NEW.kind OR to_char(OLD.date,'YYYY-MM') <> to_char(NEW.date,'YYYY-MM')) THEN
    UPDATE "MonthlyReview" SET
      "incomeConfirmedAt" = CASE WHEN NEW.kind = 'income' THEN NULL ELSE "incomeConfirmedAt" END,
      "spendingConfirmedAt" = CASE WHEN NEW.kind = 'expense' THEN NULL ELSE "spendingConfirmedAt" END,
      "reviewCompletedAt" = NULL, revision = revision + 1, "updatedAt" = CURRENT_TIMESTAMP AT TIME ZONE 'UTC'
    WHERE "familyId" = NEW."familyId" AND month = to_char(NEW.date, 'YYYY-MM');
  END IF;
  RETURN NULL;
END $$;

CREATE TRIGGER cashflow_month_changed AFTER INSERT OR UPDATE OR DELETE ON "FinanceTransaction"
FOR EACH ROW EXECUTE FUNCTION invalidate_cashflow_month();

-- Legacy clients submit member names. Resolve them at the point of writing.
CREATE FUNCTION resolve_transaction_member() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW."memberName" IS DISTINCT FROM OLD."memberName" THEN
    SELECT id INTO NEW."memberId" FROM "FamilyMember"
    WHERE "familyId" = NEW."familyId" AND name = NEW."memberName" AND "archivedAt" IS NULL;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER resolve_member BEFORE INSERT OR UPDATE OF "memberName" ON "FinanceTransaction"
FOR EACH ROW EXECUTE FUNCTION resolve_transaction_member();
