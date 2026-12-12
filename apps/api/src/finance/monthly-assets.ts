import {
  decimalToMoney,
  sumMoney,
  nextMonthStart,
  monthSnapshotDate,
  previousMonth,
  formatDate
} from "./finance-values";
import type { Prisma } from "@prisma/client";
import type { MonthlyAssets } from "@family-finance/shared";

const DEFAULT_FAMILY_ID = "default-family";
export async function readMonthlyAssets(tx: Prisma.TransactionClient, month: string): Promise<MonthlyAssets> {
  const [result] = await readMonthlyAssetMonths(tx, [month]);
  return result!;
}

export async function readMonthlyAssetMonths(tx: Prisma.TransactionClient, months: string[]): Promise<MonthlyAssets[]> {
  const periods = months.map((month) => ({
    month,
    end: new Date(`${formatDate(nextMonthStart(month))}T00:00:00+08:00`),
    date: monthSnapshotDate(month),
    previousDate: monthSnapshotDate(previousMonth(month))
  }));
  const firstEnd = periods[0]!.end;
  const lastEnd = periods.at(-1)!.end;
  const dates = periods.map(({ date }) => date);
  const [reviews, accounts] = await Promise.all([
    tx.monthlyReview.findMany({
      where: { familyId: DEFAULT_FAMILY_ID, month: { in: months } },
      select: { month: true, assetsConfirmedAt: true, revision: true, liabilitiesConfirmedAt: true }
    }),
    tx.account.findMany({
      where: {
        familyId: DEFAULT_FAMILY_ID,
        OR: [
          { createdAt: { lt: lastEnd }, OR: [{ deletedAt: null }, { deletedAt: { gte: firstEnd } }] },
          { snapshots: { some: { date: { in: dates } } } },
          { monthlyProfits: { some: { month: { in: months } } } }
        ]
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: {
        id: true,
        name: true,
        ownerName: true,
        createdAt: true,
        deletedAt: true,
        legacyPortfolioId: true,
        _count: { select: { convertedAssets: true } },
        snapshots: {
          where: { date: { in: [periods[0]!.previousDate, ...dates] } },
          select: { date: true, value: true }
        },
        monthlyProfits: { where: { month: { in: months } }, select: { month: true, value: true } }
      }
    })
  ]);
  const savedAtByMonth = new Map(reviews.map(({ month, assetsConfirmedAt }) => [month, assetsConfirmedAt]));
  const accountsWithValues = accounts.map(({ snapshots, monthlyProfits, ...account }) => ({
    ...account,
    values: new Map(snapshots.map(({ date, value }) => [date.getTime(), decimalToMoney(value)])),
    profits: new Map(monthlyProfits.map(({ month, value }) => [month, decimalToMoney(value)]))
  }));
  return periods.map(({ month, end, date, previousDate }) => {
    const review = reviews.find((item) => item.month === month);
    const savedAt = savedAtByMonth.get(month) ?? null;
    const rows = accountsWithValues.flatMap(
      ({ id, name, ownerName, createdAt, deletedAt, legacyPortfolioId, _count, values, profits }) => {
        const value = values.get(date.getTime());
        const cumulativeProfit = profits.get(month);
        const recordable =
          value !== undefined || (!_count?.convertedAssets && createdAt < end && (!deletedAt || deletedAt >= end));
        if (!recordable && cumulativeProfit === undefined) return [];
        const counted =
          recordable &&
          savedAt !== null &&
          (createdAt <= savedAt || (legacyPortfolioId != null && value !== undefined));
        return [
          {
            counted,
            account: {
              id,
              name,
              ownerName,
              balance: !savedAt || counted ? (value ?? null) : null,
              previousBalance: values.get(previousDate.getTime()) ?? null,
              cumulativeProfit,
              recordable
            }
          }
        ];
      }
    );
    const recorded = rows.filter(({ counted }) => counted).map(({ account }) => account.balance);
    const profits = rows.flatMap(({ account }) =>
      account.cumulativeProfit === undefined ? [] : [account.cumulativeProfit]
    );
    return {
      month,
      ...(review?.revision === undefined
        ? {}
        : { revision: review.revision, liabilitiesConfirmed: !!review.liabilitiesConfirmedAt }),
      savedAt: savedAt?.toISOString() ?? null,
      total: recorded.length && recorded.every((value) => value !== null) ? sumMoney(recorded) : null,
      ...(profits.length ? { cumulativeProfit: sumMoney(profits) } : {}),
      accounts: rows.map(({ account }) => account)
    };
  });
}
