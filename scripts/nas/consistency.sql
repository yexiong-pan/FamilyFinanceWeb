BEGIN READ ONLY;
-- Identifiers only. Findings require a human check of source and effective dates.
SELECT 'mortgage_principal' AS issue, m.id AS record
FROM "Mortgage" m JOIN "Liability" l ON m."liabilityId" = l.id
WHERE m."deletedAt" IS NULL AND (l."deletedAt" IS NOT NULL OR l."currentBalance" IS DISTINCT FROM
  (SELECT SUM("outstandingPrincipal") FROM "MortgageLoanPart" p WHERE p."mortgageId" = m.id))
UNION ALL
SELECT 'mortgage_bank', r.id FROM "MortgageMonthlyRepayment" r
WHERE r."totalAmount" <> r."providentFundOffset" + r."selfFundAmount" OR r."selfFundAmount" <>
  (SELECT COALESCE(SUM(amount),0) FROM "FinanceTransaction" t WHERE t."deletedAt" IS NULL AND t."sourceRecordKey" = 'mortgage:' || r.id || ':bank')
UNION ALL
SELECT 'repayment_principal', r.id FROM "MortgageMonthlyRepayment" r
JOIN "Mortgage" m ON m.id = r."mortgageId"
WHERE r."totalAmount" IS DISTINCT FROM (SELECT SUM(principal + interest) FROM "MortgageLoanPartRepayment" p WHERE p."monthlyRepaymentId" = r.id)
  OR NOT EXISTS (SELECT FROM "LiabilityRepayment" l WHERE l."liabilityId" = m."liabilityId" AND l.date = r."dueDate"
    AND l.amount = (SELECT SUM(principal) FROM "MortgageLoanPartRepayment" p WHERE p."monthlyRepaymentId" = r.id))
UNION ALL
SELECT 'medication_stock' , p.id FROM "MedicationPlan" p WHERE p."currentStock" IS NOT NULL AND p."currentStock" <>
  (SELECT COALESCE(SUM("quantityDelta"),0) FROM "MedicationInventoryEvent" e WHERE e."medicationId" = p.id)
UNION ALL
SELECT 'monthly_confirmation', r.month FROM "MonthlyReview" r WHERE r."reviewCompletedAt" IS NOT NULL AND
  (r."assetsConfirmedAt" IS NULL OR r."liabilitiesConfirmedAt" IS NULL OR r."incomeConfirmedAt" IS NULL OR r."spendingConfirmedAt" IS NULL
  OR EXISTS (SELECT FROM "FinanceTransaction" t WHERE t."familyId" = r."familyId" AND to_char(t.date,'YYYY-MM') = r.month
    AND t.kind IN ('income','expense') AND t."createdAt" > r."reviewCompletedAt"))
UNION ALL
SELECT 'unmatched_member', id FROM "FinanceTransaction" WHERE "memberId" IS NULL AND "deletedAt" IS NULL AND "memberName" <> '家庭共同'
UNION ALL
SELECT 'liability_current', l.id FROM "Liability" l JOIN "MonthlyReview" r ON r."familyId" = l."familyId"
LEFT JOIN "LiabilitySnapshot" s ON s."liabilityId" = l.id AND s.month = r.month
WHERE l."deletedAt" IS NULL AND r.month = to_char(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Shanghai','YYYY-MM')
  AND r."liabilitiesConfirmedAt" IS NOT NULL AND l."currentBalance" IS DISTINCT FROM s."currentBalance";
COMMIT;
