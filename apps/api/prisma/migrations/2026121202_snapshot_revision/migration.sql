-- Membership changes and live edits must not leave a signed-off month unchanged.
CREATE FUNCTION invalidate_balance_month() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE
  period text := to_char(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM');
  family text;
  debt boolean := TG_TABLE_NAME IN ('Liability','LiabilitySnapshot');
BEGIN
  family := CASE WHEN TG_OP = 'DELETE' THEN OLD."familyId" ELSE NEW."familyId" END;
  IF TG_TABLE_NAME = 'LiabilitySnapshot' THEN
    period := CASE WHEN TG_OP = 'DELETE' THEN OLD.month ELSE NEW.month END;
  ELSIF TG_TABLE_NAME = 'AccountSnapshot' THEN
    period := to_char(CASE WHEN TG_OP = 'DELETE' THEN OLD.date ELSE NEW.date END, 'YYYY-MM');
  END IF;
  UPDATE "MonthlyReview" SET
    "liabilitiesConfirmedAt" = CASE WHEN debt THEN NULL ELSE "liabilitiesConfirmedAt" END,
    "assetsConfirmedAt" = CASE WHEN debt THEN "assetsConfirmedAt" ELSE NULL END,
    "reviewCompletedAt" = NULL, revision = revision + 1, "updatedAt" = CURRENT_TIMESTAMP AT TIME ZONE 'UTC'
  WHERE "familyId" = family AND month = period;
  RETURN NULL;
END $$;
CREATE TRIGGER debt_changed AFTER INSERT OR UPDATE OF "currentBalance","monthlyPayment","paymentDay","repaymentSchedule",status,"remainingPeriods","deletedAt" OR DELETE ON "Liability"
FOR EACH ROW EXECUTE FUNCTION invalidate_balance_month();
CREATE TRIGGER debt_snapshot_changed AFTER INSERT OR UPDATE OR DELETE ON "LiabilitySnapshot"
FOR EACH ROW EXECUTE FUNCTION invalidate_balance_month();
CREATE TRIGGER account_changed AFTER INSERT OR UPDATE OF "currentValue","deletedAt","cumulativeProfit" OR DELETE ON "Account"
FOR EACH ROW EXECUTE FUNCTION invalidate_balance_month();
CREATE TRIGGER asset_snapshot_changed AFTER INSERT OR UPDATE OR DELETE ON "AccountSnapshot"
FOR EACH ROW EXECUTE FUNCTION invalidate_balance_month();
