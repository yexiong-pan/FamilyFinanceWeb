// Run only from scripts/test-isolated.sh, against its new disposable PostgreSQL.
const assert = require("node:assert/strict");
const { PrismaService } = require("../apps/api/dist/prisma.service");
const { PrismaFinanceRepository } = require("../apps/api/dist/finance/prisma-finance.repository");
const { FinanceService } = require("../apps/api/dist/finance/finance.service");
const { FinancialPlanningService } = require("../apps/api/dist/finance/financial-planning.service");
const { MortgageService } = require("../apps/api/dist/finance/mortgage.service");
const { HealthService } = require("../apps/api/dist/health/health.service");
const { CalendarService } = require("../apps/api/dist/calendar/calendar.service");

assert.match(
  process.env.DATABASE_URL,
  /^postgresql:\/\/review:\w+@127\.0\.0\.1:\d+\/synthetic\?schema=(review_\d+|public)$/
);
const { currentFinanceMonth } = require("../apps/api/dist/finance/finance-values");
const { buildMortgageInstallments, buildFullMortgageInstallments } = require("@family-finance/shared");
assert.equal(currentFinanceMonth(new Date("2025-12-31T15:59:59Z")), "2025-12");
assert.equal(currentFinanceMonth(new Date("2025-12-31T16:00:00Z")), "2026-01");
const db = new PrismaService();
const repo = new PrismaFinanceRepository(db);
const mort = new MortgageService(db, repo);
const fin = new FinanceService(repo, mort);
const plan = new FinancialPlanningService(db, fin, mort);
const health = new HealthService(db);
const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai" }).format(new Date());
const month = today.slice(0, 7);
const date = month + "-01";
const ownerName = "试验成员";

async function main() {
  assert.equal(await db.family.count(), 0);
  await repo.ensureBaseData();
  const { id: memberId } = await repo.createMember({ name: ownerName });
  const a = await fin.createAccount({
    name: "测试银行卡",
    type: "银行卡",
    purpose: "daily",
    currentValue: "10000",
    ownerName
  });
  await fin.saveMonthlyAssets({ month, savedAt: null, balances: [{ accountId: a.id, value: "3000.00" }] });
  await plan.updateFinancialSafetySettings({
    liquidAccountIds: [a.id],
    emergencyReserve: "0",
    plannedMonthlySavings: "0"
  });
  const recurring = await plan.createRecurringCashflow({
    name: "测试支出",
    kind: "expense",
    amount: "100",
    expenseNature: "necessary",
    dayOfMonth: Number(today.slice(-2)),
    startMonth: month,
    endMonth: month,
    isActive: true
  });
  const safety = (await plan.getFinancialSafety(month)).summary;
  assert.equal((await fin.getDashboardSummary(month)).totalAssets, "3000.00");
  assert.equal(safety.liquidAmount, "3000.00");
  assert.equal(safety.safeToSpend, "2900.00");
  assert.equal(safety.balances[0].asOf, today);
  await plan.updateRecurringCashflow(recurring.id, { ...recurring, includedThroughMonth: month });
  assert.equal((await plan.getFinancialSafety(month)).summary.safeToSpend, "3000.00");
  await plan.updateRecurringCashflow(recurring.id, recurring);
  const input = {
    name: "车贷",
    type: "carLoan",
    ownerName,
    currentBalance: "1000",
    monthlyPayment: "100",
    paymentDay: Number(today.slice(-2)),
    repaymentSchedule: "monthly",
    remainingPeriods: 10
  };
  const liability = await fin.createLiability(input);
  const calendar = new CalendarService(db, mort);
  async function checkDue(expected) {
    const day = (await calendar.getCalendar("month", month)).days.find((row) => row.date === today);
    const amount = (entries) => entries?.find((row) => row.type === "liability")?.amount;
    assert.equal(amount(day?.entries), expected);
    assert.equal(amount((await calendar.today(undefined, true)).entries), expected);
    const safety = (await plan.getFinancialSafety(month)).summary;
    assert.equal(safety.upcomingObligations.find((row) => row.kind === "debt" && row.date === today)?.amount, expected);
  }
  await checkDue("100.00");
  await fin.repayLiability(liability.id, { date: today, amount: "40" }, month);
  await checkDue("60.00");
  await fin.repayLiability(liability.id, { date: today, amount: "60" }, month);
  await checkDue(undefined);
  assert.equal((await fin.listLiabilitiesForMonth(month))[0].remainingPeriods, 9);
  for (const part of await fin.listLiabilityRepayments(liability.id)) await fin.deleteLiabilityRepayment(part.id);
  assert.equal((await fin.listLiabilitiesForMonth(month))[0].remainingPeriods, 10);
  await fin.updateLiability(liability.id, { ...input, currentBalance: "30", remainingPeriods: 1 }, month);
  await checkDue("30.00");
  await fin.snapshotAllLiabilities(month);
  await fin.updateLiability(liability.id, { ...input, currentBalance: "800" }, month);
  assert.equal((await fin.getMonthlyReview(month)).liabilities, false);
  await fin.snapshotAllLiabilities(month);
  const annual = (await fin.getYearlyReport(month.slice(0, 4))).months.find((row) => row.month === month);
  assert.equal(annual.totalLiabilities, "800.00");
  assert.equal(annual.netAssets, (await fin.getDashboardSummary(month)).netAssets);
  assert.equal(annual.netAssets, (await fin.getMonthlySnapshot(month)).summary.netAssets);
  await fin.confirmMonthlySpending(month);
  await plan.confirmMonthlyIncome(month);
  await plan.updateMonthlyReviewContent(month, { summary: "保留复盘" });
  await plan.completeMonthlyReview(month);
  const bill = {
    source: "wechat",
    memberName: ownerName,
    items: [{ date, kind: "expense", amount: "123.00", categoryName: "其他", sourceRecordId: "sample" }]
  };
  await fin.importTransactions(bill);
  const review = await plan.getMonthlyReviewDetail(month);
  assert.equal(review.state, "draft");
  assert.equal(review.status.spending, false);
  assert.equal(review.content.summary, "保留复盘");
  await fin.confirmMonthlySpending(month);
  await fin.importTransactions(bill);
  assert.equal((await fin.getMonthlyReview(month)).spending, true);
  await fin.updateLiability(
    liability.id,
    { ...input, status: "paidOff", currentBalance: "0", remainingPeriods: 0 },
    month
  );
  await checkDue(undefined);
  assert.equal((await plan.getFinancialSafety(month)).summary.debtPayments, "0.00");

  const loan = await mort.createMortgage({
    name: "测试房贷",
    ownerName,
    repaymentDay: 1,
    parts: [
      {
        kind: "commercial",
        name: "商贷",
        initialPrincipal: "10000",
        annualRate: "3.1250",
        rateType: "fixed",
        repaymentMethod: "equalPrincipal",
        firstRepaymentDate: date,
        totalPeriods: 10
      }
    ]
  });
  assert.equal(Number(loan.loanParts[0].rateVersions[0].annualRate), 3.125);
  const adj = { loanPartId: loan.loanParts[0].id, annualRate: "3.1234", effectiveDate: date, source: "bankNotice" };
  const preview = await mort.previewRateAdjustment(loan.id, adj);
  const adjusted = await mort.applyRateAdjustment(loan.id, adj);
  assert.equal(adjusted.loanParts[0].rateVersions[0].annualRate, preview.newAnnualRate);
  const readBack = (await mort.listMortgages())[0].loanParts[0];
  const schedule = buildFullMortgageInstallments(readBack);
  const installments = buildMortgageInstallments({
    ...readBack,
    annualRate: adj.annualRate
  });
  assert.equal(schedule.length, 10);
  for (const [i, item] of schedule.entries()) {
    assert.equal(item.annualRate, adj.annualRate);
    assert.equal(item.interest, installments[i].interest);
    assert.equal(item.amount, installments[i].amount);
  }
  assert.equal(preview.adjustedMonthlyPayment, schedule[0].amount);
  assert.equal(
    preview.adjustedRemainingInterest,
    (schedule.reduce((n, row) => n + Math.round(Number(row.interest) * 100), 0) / 100).toFixed(2)
  );
  const fund = await mort.saveProvidentFundAccount({
    memberId,
    balanceUpdatedOn: date,
    basicBalance: "1500",
    supplementaryBalance: "0"
  });
  const payment = {
    month,
    parts: [{ loanPartId: loan.loanParts[0].id, principal: "1000", interest: "26" }],
    providentFundTransactions: [
      {
        accountId: fund.id,
        basicContribution: "100",
        supplementaryContribution: "0",
        basicOffset: "800",
        supplementaryOffset: "0"
      }
    ],
    bankAccountId: a.id
  };
  await mort.confirmMonthlyRepayment(loan.id, payment);
  assert.equal(Number((await db.providentFundAccount.findFirstOrThrow()).basicBalance), 800);
  const bank = await db.financeTransaction.findFirstOrThrow({ where: { kind: "transfer", deletedAt: null } });
  assert.equal(Number(bank.amount), 226);
  await assert.rejects(fin.deleteTransaction(bank.id), /房贷/);
  const [repay] = await fin.listLiabilityRepayments(loan.liabilityId);
  for (const attempt of [
    () => fin.deleteLiabilityRepayment(repay.id),
    () => fin.deleteLiability(loan.liabilityId),
    () => fin.updateLiability(loan.liabilityId, input, month),
    () => fin.repayLiability(loan.liabilityId, { date, amount: "1" }, month)
  ]) {
    await assert.rejects(attempt, /房贷/);
  }
  assert.equal(
    Number((await db.liability.findUniqueOrThrow({ where: { id: loan.liabilityId } })).currentBalance),
    9000
  );
  assert.equal(await db.mortgageMonthlyRepayment.count(), 1);
  assert.equal(await db.financeTransaction.count({ where: { kind: "transfer" } }), 1);

  const [confirmed] = await mort.monthlyRepayments(month);
  assert.equal(confirmed.reversible, true);
  // A mismatch discovered at the end of the reversal must roll back every earlier mutation.
  await db.financeTransaction.update({ where: { id: bank.id }, data: { amount: "225" } });
  await assert.rejects(mort.reverseMonthlyRepayment(loan.id, confirmed.id), /银行卡补款/);
  assert.equal(Number((await db.providentFundAccount.findFirstOrThrow()).basicBalance), 800);
  assert.equal((await mort.listMortgages())[0].loanParts[0].outstandingPrincipal, "9000.00");
  assert.equal(await db.liabilityRepayment.count(), 1);
  await db.financeTransaction.update({ where: { id: bank.id }, data: { amount: "226" } });
  await mort.reverseMonthlyRepayment(loan.id, confirmed.id);
  assert.equal((await mort.listMortgages())[0].loanParts[0].outstandingPrincipal, "10000.00");
  assert.equal(await db.financeTransaction.count({ where: { kind: "transfer", deletedAt: null } }), 0);
  assert.equal(Number((await db.providentFundAccount.findFirstOrThrow()).basicBalance), 1500);
  assert.equal(await db.providentFundAccountTransaction.count(), 0);
  assert.equal(await db.mortgageLoanPartRepayment.count(), 0);
  assert.equal(await db.liabilityRepayment.count(), 0);
  await mort.confirmMonthlyRepayment(loan.id, payment);
  const mp = {
    name: "测试药品",
    administrationRoute: "oral",
    frequency: "daily",
    doseUnit: "片",
    stockUnit: "片",
    doseQuantity: "1",
    inventoryPerDose: "1",
    initialStock: "10",
    scheduleSlots: [{ id: "s", label: "早" }],
    startDate: date,
    lowStockDays: 7
  };
  const med = await health.createMedicationPlan(memberId, mp);
  const save = (status) => health.saveMedicationDose(med.id, { scheduledDate: date, slotId: "s", status });
  await Promise.all([save("taken"), save("taken")]);
  await health.updateMedicationPlan(med.id, { ...mp, inventoryPerDose: "2" });
  await save("taken");
  await Promise.all([save("missed"), save("missed")]);
  assert.equal(Number((await db.medicationPlan.findFirstOrThrow()).currentStock), 10);
  assert.equal(
    Number((await db.medicationInventoryEvent.aggregate({ _sum: { quantityDelta: true } }))._sum.quantityDelta),
    10
  );
  await health.createBodyMeasurement(memberId, {
    measuredAt: today + "T00:15:00.000Z",
    weightKg: "70",
    context: "morningFasting"
  });
  const todaySummary = await calendar.today([memberId], true);
  assert.deepEqual(todaySummary.weightRecordedMemberIds, [memberId]);
  assert.equal(todaySummary.entries.some(row => row.type === "weight"), false);
  assert.deepEqual((await calendar.today([], false)).weightRecordedMemberIds, []);
  await fin.deleteMember(memberId);
  assert.equal(await db.bodyMeasurement.count(), 1);
  assert.equal(await db.medicationPlan.count(), 1);
  assert.equal(await db.medicationDoseRecord.count(), 1);
  assert.ok((await db.familyMember.findUniqueOrThrow({ where: { id: memberId } })).archivedAt);
  assert.equal((await fin.listMembers()).includes(ownerName), false);
  await repo.restoreMember(memberId);
  await repo.updateMember(memberId, { name: "改名测试" });
  const imported = await db.financeTransaction.findFirstOrThrow({ where: { kind: "expense" } });
  assert.equal(imported.memberId, memberId);
  assert.equal(imported.memberName, ownerName);
  assert.ok(imported.importJobId);
  assert.equal((await fin.listTransactions({ month })).find((t) => t.id === imported.id).memberName, "改名测试");
  await repo.updateMember(memberId, { name: ownerName });
  const { TransactionImportsController } = require("../apps/api/dist/finance/transaction-imports");
  const batches = new TransactionImportsController(db);
  const restoreBill = {
    ...bill,
    items: ["one", "two"].map((sourceRecordId) => ({ ...bill.items[0], sourceRecordId }))
  };
  await fin.importTransactions(restoreBill);
  const batch = (await batches.recent()).find((job) => job.count === 2);
  const toKeep = await db.financeTransaction.findFirstOrThrow({ where: { importJobId: batch.id } });
  await fin.confirmTransaction(toKeep.id);
  await assert.rejects(batches.undo(batch.id, batch), /批次/);
  const refreshed = (await batches.recent()).find((job) => job.id === batch.id);
  assert.equal(refreshed.protected, 1);
  assert.equal((await batches.undo(batch.id, refreshed)).count, 1);
  assert.equal((await fin.importTransactions(restoreBill)).imported, 1);
  const oldMonth = "2023-12";
  await fin.confirmMonthlySpending(oldMonth);
  await db.financeTransaction.update({ where: { id: imported.id }, data: { date: new Date(oldMonth + "-31") } });
  assert.equal((await fin.getMonthlyReview(oldMonth)).spending, false);
  assert.equal((await fin.getMonthlyReview(month)).spending, false);
  await db.financeTransaction.update({ where: { id: imported.id }, data: { date: new Date(date) } });
  await db.account.update({ where: { id: a.id }, data: { createdAt: new Date("2023-12-01") } });
  await fin.saveMonthlyAssets({ month: oldMonth, savedAt: null, balances: [{ accountId: a.id, value: "0" }] });
  assert.equal((await fin.getMonthlyAssets(oldMonth)).total, "0.00");
  assert.equal((await fin.getMonthlyAssets("2024-01")).total, null);
  assert.equal((await db.account.findUniqueOrThrow({ where: { id: a.id } })).currentValue.toString(), "3000");
  await db.liability.update({ where: { id: liability.id }, data: { createdAt: new Date("2023-12-01") } });
  await assert.rejects(fin.snapshotAllLiabilities(oldMonth), /历史/);
  await fin.updateLiability(liability.id, { ...input, currentBalance: "100" }, oldMonth);
  await fin.snapshotAllLiabilities(oldMonth);
  assert.equal((await fin.getYearlyReport("2023")).months[11].netAssets, "-100.00");
  await fin.snapshotAllLiabilities(month);
  assert.equal(
    (await fin.getMonthlySnapshot(month)).summary.netAssets,
    (await fin.getDashboardSummary(month)).netAssets
  );
  const { migrate } = require("../apps/api/dist/scripts/split-investment-assets");
  const familyId = "legacy-investment";
  await db.family.create({ data: { id: familyId, name: "旧投资测试" } });
  const portfolio = await db.account.create({
    data: {
      familyId,
      name: "组合",
      type: "基金",
      purpose: "investment",
      ownerName,
      currentValue: "100",
      cashBalance: "0",
      cumulativeProfit: "10"
    }
  });
  await db.investmentHolding.create({
    data: {
      familyId,
      accountId: portfolio.id,
      name: "测试基金",
      code: "test",
      type: "fund",
      marketValue: "100",
      investedAmount: "90",
      profit: "10"
    }
  });
  await db.accountSnapshot.create({
    data: {
      familyId,
      accountId: portfolio.id,
      date: new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(-2)), 0)),
      value: "100"
    }
  });
  const closed = await db.monthlyReview.create({
    data: {
      familyId,
      month,
      incomeConfirmedAt: new Date(),
      spendingConfirmedAt: new Date(),
      liabilitiesConfirmedAt: new Date(),
      assetsConfirmedAt: new Date(),
      reviewCompletedAt: new Date()
    }
  });
  const split = () => db.$transaction((tx) => migrate(tx, true, familyId), { isolationLevel: "Serializable" });
  assert.equal((await split()).applied, 1);
  assert.equal((await split()).applied, 0);
  const retained = await db.monthlyReview.findUniqueOrThrow({ where: { id: closed.id } });
  assert.deepEqual(retained.assetsConfirmedAt, closed.assetsConfirmedAt);
  assert.deepEqual(retained.reviewCompletedAt, closed.reviewCompletedAt);
  console.log("PostgreSQL regression checks passed");
}
main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
