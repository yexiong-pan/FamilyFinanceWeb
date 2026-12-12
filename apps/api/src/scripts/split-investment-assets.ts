import "dotenv/config";
import { Prisma, PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const zero = new Prisma.Decimal(0);
const sum = (values: Prisma.Decimal[]) => values.reduce((total, value) => total.plus(value), zero);
const monthFormatter = new Intl.DateTimeFormat("sv-SE", {
  year: "numeric", month: "2-digit", timeZone: "Asia/Shanghai"
});
const currentMonth = monthFormatter.format(new Date());

const include = {
  holdings: { include: { snapshots: { orderBy: { month: "asc" as const } } } },
  snapshots: true, monthlyProfits: true, _count: { select: { recurringCashflows: true } }
} satisfies Prisma.AccountInclude;
type Portfolio = Prisma.AccountGetPayload<{ include: typeof include }>;

export function planSplit(portfolio: Portfolio, confirmedAt: Date | null, existingIds: Set<string>) {
  const { familyId, holdings } = portfolio;
  const problems: string[] = [];
  const retainedMonths: string[] = [];
  const holdingsWithHistory = holdings.map((holding) => {
    let realized = zero;
    const monthly = new Map(holding.snapshots.map((s) => {
      realized = realized.plus(s.realizedProfit);
      return [s.month, { value: s.marketValue, profit: s.marketValue.minus(s.investedAmount).plus(realized) }];
    }));
    const liveRealized = sum(holding.snapshots.filter((s) => s.month <= currentMonth).map((s) => s.realizedProfit));
    return { holding, monthly, profit: holding.profit.plus(liveRealized) };
  });
  const accounts = holdingsWithHistory.map(({ holding, profit }) => ({
    id: `asset-${holding.id}`, familyId, name: holding.name, type: holding.type === "stock" ? "股票" : "基金",
    ownerName: portfolio.ownerName, purpose: portfolio.purpose, balanceRecordedAt: portfolio.balanceRecordedAt,
    currentValue: holding.deletedAt ? zero : holding.marketValue,
    cumulativeProfit: holding.deletedAt ? null : profit, legacyPortfolioId: portfolio.id,
    // Imported closed positions exist only for their recorded historical months.
    ...(holding.deletedAt ? { createdAt: holding.deletedAt, deletedAt: holding.deletedAt } : {}),
    note: [holding.code, holding.note].filter(Boolean).join(" ") || null
  }));
  if (accounts.some((a) => existingIds.has(a.id))) problems.push("目标资产 ID 已存在，请核查是否手动迁移过");
  if (holdings.some((h) => h.familyId !== familyId || h.snapshots.some((s) => s.familyId !== familyId)) ||
      portfolio.snapshots.some((s) => s.familyId !== familyId)) problems.push("存在跨家庭关联");
  if (holdings.every((h) => h.deletedAt)) problems.push("没有有效持仓，需确认原账户的处理方式");
  for (const h of holdings) {
    if (!h.deletedAt) continue;
    const month = monthFormatter.format(h.deletedAt);
    if (month >= currentMonth || h.snapshots.some((s) => s.month >= month ||
        !s.realizedProfit.isZero() || !s.redemptionAmount.isZero() || !s.redemptionCost.isZero())) {
      problems.push(`已关闭持仓「${h.name}」的关闭月份或赎回收益需核对`);
    }
  }
  if (portfolio._count.recurringCashflows) problems.push("存在定期收支，请先确认收付款账户");
  if (!portfolio.cashBalance.isZero()) problems.push("含独立现金余额，需确认现金归属");
  if (!portfolio.currentValue.equals(sum(accounts.map((a) => a.currentValue)))) problems.push("当前余额与持仓合计不符");
  if (portfolio.cumulativeProfit && !portfolio.cumulativeProfit.equals(sum(accounts.map((a) => a.cumulativeProfit ?? zero)))) {
    problems.push("当前累计收益与持仓收益合计不符");
  }

  const oldProfits = new Map(portfolio.monthlyProfits.map((p) => [p.month, p.value]));
  const monthEnds = new Map(portfolio.snapshots.filter(({ date }) =>
    new Date(date.getTime() + 86_400_000).getUTCDate() === 1
  ).map((s) => [s.date.toISOString().slice(0, 7), s]));
  const months = new Set([...monthEnds.keys(), ...oldProfits.keys(), ...holdings.flatMap((h) => h.snapshots.map((s) => s.month))]);
  const balances: Prisma.AccountSnapshotCreateManyInput[] = [];
  const profits: Prisma.AccountMonthlyProfitCreateManyInput[] = [];
  const replacedSnapshots: string[] = [];
  const replacedProfits: string[] = [];
  for (const month of months) {
    const snapshot = monthEnds.get(month);
    const positions = holdingsWithHistory.filter(({ holding }) => !holding.deletedAt || month < monthFormatter.format(holding.deletedAt));
    const useLive = month === currentMonth && snapshot?.value.equals(portfolio.currentValue) &&
      confirmedAt && positions.every(({ holding, monthly }) => holding.updatedAt <= confirmedAt && !monthly.has(month));
    const rows = positions.flatMap(({ holding, monthly, profit }) => {
      const entry = useLive ? { value: holding.marketValue, profit } : monthly.get(month);
      return entry ? [{ accountId: `asset-${holding.id}`, ...entry }] : [];
    });
    if (snapshot && rows.length > 0 && rows.length === positions.length && (!snapshot.cashBalance || snapshot.cashBalance.isZero()) &&
        snapshot.value.equals(sum(rows.map((r) => r.value)))) {
      balances.push(...rows.map(({ accountId, value }) => ({ familyId, accountId, date: snapshot.date, value })));
      replacedSnapshots.push(snapshot.id);
    } else if (snapshot) {
      if (month >= currentMonth) problems.push(`${month} 的账户合计无法分配到各项资产`);
      else retainedMonths.push(month);
    } else if (rows.length) {
      problems.push(`${month} 有持仓记录但缺少账户月末快照，需确认该月资产总额`);
    }
    const oldProfit = oldProfits.get(month);
    if (!rows.length || (oldProfit && !oldProfit.equals(sum(rows.map((r) => r.profit))))) {
      if (oldProfit && month >= currentMonth) problems.push(`${month} 的账户收益无法分配到各项资产`);
      else if (oldProfit) retainedMonths.push(`${month} 收益`);
      continue;
    }
    profits.push(...rows.map(({ accountId, profit }) => ({ accountId, month, value: profit })));
    if (oldProfit) replacedProfits.push(month);
  }
  return { portfolio, problems, retainedMonths, accounts, balances, profits, replacedSnapshots, replacedProfits };
}

export async function migrate(tx: Prisma.TransactionClient, apply: boolean, familyId: string) {
  if (apply) {
    await tx.$executeRaw`SET LOCAL lock_timeout = '5s'`;
    // Hold writers until both the reconciliation and the commit finish.
    await tx.$executeRaw`LOCK TABLE "Account", "AccountSnapshot", "AccountMonthlyProfit", "InvestmentHolding",
      "InvestmentSnapshot", "MonthlyReview", "RecurringCashflow" IN SHARE ROW EXCLUSIVE MODE`;
  } else {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
  }
  const [target] = await tx.$queryRaw<{ database: string; schema: string }[]>`
    SELECT current_database() AS database, current_schema() AS schema`;
  console.log({ mode: apply ? "应用迁移" : "只读预检", ...target, familyId });
  await tx.family.findUniqueOrThrow({ where: { id: familyId }, select: { id: true } });
  const portfolios = await tx.account.findMany({
    where: { familyId, deletedAt: null, holdings: { some: {} } }, include, orderBy: { id: "asc" }
  });
  const ids = portfolios.flatMap((p) => p.holdings.map((h) => `asset-${h.id}`));
  const existing = await tx.account.findMany({ where: { id: { in: ids } }, select: { id: true } });
  const existingIds = new Set(existing.map((a) => a.id));
  const review = await tx.monthlyReview.findUnique({ where: { familyId_month: { familyId, month: currentMonth } } });
  const plans = portfolios.map((p) => planSplit(p, review?.assetsConfirmedAt ?? null, existingIds));
  for (const p of plans) {
    console.log({ portfolio: p.portfolio.name, assets: p.accounts.length, monthEndRows: p.balances.length,
      profitRows: p.profits.length, retainedAggregateMonths: p.retainedMonths, problems: p.problems });
  }
  if (plans.some((p) => p.problems.length)) throw new Error("存在待核对项目，本次未迁移任何账户。");
  if (!apply || !plans.length) return { portfolios: plans.length, applied: 0 };

  const liveTotal = () => tx.account.aggregate({ where: { familyId, deletedAt: null }, _sum: { currentValue: true } });
  const historyTotals = () => tx.accountSnapshot.groupBy({ by: ["date"], where: { familyId }, _sum: { value: true }, orderBy: { date: "asc" } });
  const before = await liveTotal();
  const historyBefore = await historyTotals();
  const confirmations = await tx.monthlyReview.findMany({
    where: {familyId, assetsConfirmedAt: {not: null}},
    select: {id:true, assetsConfirmedAt:true, reviewCompletedAt:true}
  });
  for (const p of plans) {
    await tx.account.createMany({ data: p.accounts });
    await tx.accountSnapshot.createMany({ data: p.balances });
    await tx.accountMonthlyProfit.createMany({ data: p.profits });
    await tx.accountSnapshot.deleteMany({ where: { familyId, accountId: p.portfolio.id, id: { in: p.replacedSnapshots } } });
    await tx.accountMonthlyProfit.deleteMany({ where: { accountId: p.portfolio.id, month: { in: p.replacedProfits } } });
    await tx.account.update({ where: { id: p.portfolio.id }, data: { deletedAt: new Date() } });
  }
  const after = await liveTotal();
  if (!before._sum.currentValue?.equals(after._sum.currentValue ?? zero) ||
      JSON.stringify(historyBefore) !== JSON.stringify(await historyTotals())) throw new Error("当前或历史资产合计核对失败，已回滚。");
  // The representation changed under table locks. Only restore confirmations
  // after both live and every historical total have been reconciled.
  for (const {id,assetsConfirmedAt,reviewCompletedAt} of confirmations) {
    await tx.monthlyReview.updateMany({where: {id, assetsConfirmedAt:null},data:{assetsConfirmedAt,reviewCompletedAt}});
  }
  return { portfolios: plans.length, applied: ids.length };
}

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const familyArgs = args.filter((arg) => arg.startsWith("--family="));
  if (args.some((arg) => arg !== "--apply" && !arg.startsWith("--family=")) ||
      new Set(args).size !== args.length || familyArgs.length > 1 || familyArgs[0] === "--family=") {
    throw new Error("用法: finance:split-investments [--apply] [--family=家庭ID]");
  }
  const familyId = familyArgs[0]?.slice("--family=".length) ?? "default-family";
  const result = await prisma.$transaction((tx) => migrate(tx, apply, familyId),
    { isolationLevel: "Serializable", timeout: 120_000 });
  console.log(result);
}

if (require.main === module) {
  main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
}
