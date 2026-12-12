import {
  businessMonthEnd,
  decimalToMoney,
  moneyToCents,
  centsToMoney,
  sumMoney,
  addMoney,
  subtractMoney,
  monthSnapshotDate,
  previousMonth
} from "./finance-values";
import { readMonthlyAssetMonths } from "./monthly-assets";
import type { Prisma } from "@prisma/client";
import type { MonthlyAssets, MonthlySnapshotData } from "@family-finance/shared";
import type { YearlySnapshotInput } from "./yearly-report";

const DEFAULT_FAMILY_ID = "default-family";
function validDebt(month: string) {
  return { month, liability: { OR: [{ deletedAt: null }, { deletedAt: { gte: businessMonthEnd(month) } }] } };
}
export class SnapshotReports {
  constructor(private readonly prisma: Prisma.TransactionClient) {}
  async getMonthlySnapshot(month: string): Promise<MonthlySnapshotData> {
    const previous = previousMonth(month);
    const currentDate = monthSnapshotDate(month);
    const previousDate = monthSnapshotDate(previous);
    const [
      rawAssets,
      rawPreviousAssets,
      assetMonths,
      liabilities,
      previousLiabilities,
      investments,
      previousInvestments,
      investmentHistory,
      review
    ] = await Promise.all([
      this.prisma.accountSnapshot.findMany({
        where: { familyId: DEFAULT_FAMILY_ID, date: currentDate },
        include: { account: { select: { name: true, type: true, ownerName: true } } }
      }),
      this.prisma.accountSnapshot.findMany({
        where: { familyId: DEFAULT_FAMILY_ID, date: previousDate },
        include: { account: { select: { name: true, type: true, ownerName: true } } }
      }),
      readMonthlyAssetMonths(this.prisma, [previous, month]),
      this.prisma.liabilitySnapshot.findMany({
        where: { familyId: DEFAULT_FAMILY_ID, ...validDebt(month) },
        include: { liability: { select: { name: true, ownerName: true } } }
      }),
      this.prisma.liabilitySnapshot.findMany({
        where: { familyId: DEFAULT_FAMILY_ID, ...validDebt(previous) },
        include: { liability: { select: { name: true, ownerName: true } } }
      }),
      this.prisma.investmentSnapshot.findMany({
        where: { familyId: DEFAULT_FAMILY_ID, month },
        include: {
          holding: {
            select: { name: true, code: true, account: { select: { name: true } } }
          }
        }
      }),
      this.prisma.investmentSnapshot.findMany({
        where: { familyId: DEFAULT_FAMILY_ID, month: previous },
        include: {
          holding: {
            select: { name: true, code: true, account: { select: { name: true } } }
          }
        }
      }),
      this.prisma.investmentSnapshot.findMany({
        where: { familyId: DEFAULT_FAMILY_ID, month: { lte: month } },
        orderBy: { month: "asc" }
      }),
      this.prisma.monthlyReview.findUnique({
        where: { familyId_month: { familyId: DEFAULT_FAMILY_ID, month } }
      })
    ]);

    const [prior, current] = assetMonths;
    const counted = (row: { accountId: string }, data: MonthlyAssets) =>
      data.accounts.some((item) => item.id === row.accountId && item.balance !== null);
    const assets = rawAssets.filter((row) => counted(row, current!));
    const previousAssets = rawPreviousAssets.filter((row) => counted(row, prior!));
    const previousAssetById = new Map(previousAssets.map((item) => [item.accountId, decimalToMoney(item.value)]));
    const previousLiabilityById = new Map(
      previousLiabilities.map((item) => [item.liabilityId, decimalToMoney(item.currentBalance)])
    );
    const previousInvestmentById = new Map(
      previousInvestments.map((item) => {
        const investedAmount = decimalToMoney(item.investedAmount);
        const marketValue = decimalToMoney(item.marketValue);
        return [
          item.holdingId,
          {
            investedAmount,
            marketValue,
            profit: subtractMoney(marketValue, investedAmount)
          }
        ];
      })
    );
    const hasPreviousInvestmentPeriod = previousInvestments.length > 0;

    const assetItems = assets.map((item) => {
      const value = decimalToMoney(item.value);
      const previousValue = previousAssetById.get(item.accountId);
      return {
        accountId: item.accountId,
        accountName: item.account.name,
        accountType: item.account.type,
        ownerName: item.account.ownerName,
        value,
        ...(previousValue === undefined ? {} : { change: subtractMoney(value, previousValue) })
      };
    });
    const liabilityItems = liabilities.map((item) => {
      const currentBalance = decimalToMoney(item.currentBalance);
      const previousValue = previousLiabilityById.get(item.liabilityId);
      return {
        liabilityId: item.liabilityId,
        liabilityName: item.liability.name,
        ownerName: item.liability.ownerName,
        currentBalance,
        ...(item.monthlyPayment === null ? {} : { monthlyPayment: decimalToMoney(item.monthlyPayment) }),
        ...(item.remainingPeriods === null ? {} : { remainingPeriods: item.remainingPeriods }),
        ...(previousValue === undefined ? {} : { change: subtractMoney(currentBalance, previousValue) })
      };
    });
    const investmentItems = investments.map((item) => {
      const investedAmount = decimalToMoney(item.investedAmount);
      const marketValue = decimalToMoney(item.marketValue);
      const profit = subtractMoney(marketValue, investedAmount);
      const investedCents = moneyToCents(investedAmount);
      const previousItem = previousInvestmentById.get(item.holdingId);
      const contributionAmount = decimalToMoney(item.contributionAmount ?? 0);
      const redemptionAmount = decimalToMoney(item.redemptionAmount ?? 0);
      const redemptionCost = decimalToMoney(item.redemptionCost ?? 0);
      const realizedProfit = decimalToMoney(item.realizedProfit ?? 0);
      const previousProfit = previousItem?.profit ?? "0.00";
      const periodProfit = addMoney(subtractMoney(profit, previousProfit), realizedProfit);
      const periodDenominatorCents =
        moneyToCents(previousItem?.marketValue ?? "0") +
        Math.round(moneyToCents(contributionAmount) / 2) -
        Math.round(moneyToCents(redemptionAmount) / 2);
      return {
        holdingId: item.holdingId,
        holdingName: item.holding.name,
        code: item.holding.code,
        accountName: item.holding.account.name,
        investedAmount,
        marketValue,
        profit,
        returnRate: investedCents === 0 ? 0 : Math.round((moneyToCents(profit) / investedCents) * 10000) / 100,
        contributionAmount,
        redemptionAmount,
        redemptionCost,
        realizedProfit,
        ...(hasPreviousInvestmentPeriod
          ? {
              periodProfit,
              ...(periodDenominatorCents <= 0
                ? {}
                : {
                    periodReturnRate: Math.round((moneyToCents(periodProfit) / periodDenominatorCents) * 10000) / 100
                  })
            }
          : {}),
        ...(previousItem === undefined ? {} : { change: subtractMoney(marketValue, previousItem.marketValue) })
      };
    });

    const totalAssets = current!.total ?? "0.00";
    const totalLiabilities = sumMoney(
      liabilities
        .filter((row) => !row.status || row.status === "active")
        .map((row) => decimalToMoney(row.currentBalance))
    );
    const investmentMarketValue = sumMoney(investmentItems.map((item) => item.marketValue));
    const investmentInvested = sumMoney(investmentItems.map((item) => item.investedAmount));
    const investmentContribution = sumMoney(investmentItems.map((item) => item.contributionAmount));
    const investmentRedemption = sumMoney(investmentItems.map((item) => item.redemptionAmount));
    const investmentRealizedProfit = sumMoney(investmentItems.map((item) => item.realizedProfit));
    const previousInvestmentMarketValue = sumMoney(previousInvestments.map((item) => decimalToMoney(item.marketValue)));
    const previousInvestmentInvested = sumMoney(previousInvestments.map((item) => decimalToMoney(item.investedAmount)));
    const currentUnrealizedProfit = subtractMoney(investmentMarketValue, investmentInvested);
    const previousUnrealizedProfit = subtractMoney(previousInvestmentMarketValue, previousInvestmentInvested);
    const investmentPeriodProfit = addMoney(
      subtractMoney(currentUnrealizedProfit, previousUnrealizedProfit),
      investmentRealizedProfit
    );
    const investmentPeriodDenominatorCents =
      moneyToCents(previousInvestmentMarketValue) +
      Math.round(moneyToCents(investmentContribution) / 2) -
      Math.round(moneyToCents(investmentRedemption) / 2);
    const cumulativeRealizedProfit = sumMoney(
      investmentHistory.map((item) => decimalToMoney(item.realizedProfit ?? 0))
    );
    const cumulativeRedemptionCost = sumMoney(
      investmentHistory.map((item) => decimalToMoney(item.redemptionCost ?? 0))
    );
    const investmentCumulativeProfit = addMoney(currentUnrealizedProfit, cumulativeRealizedProfit);
    const investmentCumulativeCostCents = moneyToCents(investmentInvested) + moneyToCents(cumulativeRedemptionCost);
    const investmentMonths = summarizeInvestmentMonths(investmentHistory);
    const investmentMonthByKey = new Map(investmentMonths.map((item) => [item.month, item]));
    const yearMonths = investmentMonths.filter(
      (item) => item.month.startsWith(`${month.slice(0, 4)}-`) && item.month <= month
    );
    let investmentYearProfitCents = 0;
    let investmentYearGrowth = 1;
    let hasInvestmentYearRate = false;
    for (const item of yearMonths) {
      const previousItem = investmentMonthByKey.get(previousMonth(item.month));
      if (!previousItem) continue;
      const periodProfitCents =
        item.unrealizedProfitCents - previousItem.unrealizedProfitCents + item.realizedProfitCents;
      investmentYearProfitCents += periodProfitCents;
      const denominatorCents =
        previousItem.marketValueCents + Math.round(item.contributionCents / 2) - Math.round(item.redemptionCents / 2);
      if (denominatorCents > 0) {
        investmentYearGrowth *= 1 + periodProfitCents / denominatorCents;
        hasInvestmentYearRate = true;
      }
    }
    const netAssets = subtractMoney(totalAssets, totalLiabilities);
    const previousNetAssets = subtractMoney(
      prior!.total ?? "0.00",
      sumMoney(
        previousLiabilities
          .filter((row) => !row.status || row.status === "active")
          .map((item) => decimalToMoney(item.currentBalance))
      )
    );
    const hasPrevious =
      prior!.total !== null &&
      current!.total !== null &&
      review?.liabilitiesConfirmedAt &&
      (
        await this.prisma.monthlyReview.findUnique({
          where: { familyId_month: { familyId: DEFAULT_FAMILY_ID, month: previous } }
        })
      )?.liabilitiesConfirmedAt;

    return {
      month,
      review: {
        month,
        revision: review?.revision ?? 0,
        spending: Boolean(review?.spendingConfirmedAt),
        income: Boolean(review?.incomeConfirmedAt),
        assets: current!.total !== null,
        liabilities: Boolean(review?.liabilitiesConfirmedAt),
        investments: Boolean(review?.investmentsConfirmedAt),
        review: Boolean(review?.reviewCompletedAt)
      },
      summary: {
        totalAssets,
        totalLiabilities,
        netAssets,
        investmentMarketValue,
        investmentProfit: currentUnrealizedProfit,
        investmentContribution,
        investmentRedemption,
        ...(hasPreviousInvestmentPeriod
          ? {
              investmentPeriodProfit,
              ...(investmentPeriodDenominatorCents <= 0
                ? {}
                : {
                    investmentPeriodReturnRate:
                      Math.round((moneyToCents(investmentPeriodProfit) / investmentPeriodDenominatorCents) * 10000) /
                      100
                  })
            }
          : {}),
        investmentYearProfit: centsToMoney(investmentYearProfitCents),
        ...(hasInvestmentYearRate
          ? {
              investmentYearReturnRate: Math.round((investmentYearGrowth - 1) * 10000) / 100
            }
          : {}),
        investmentCumulativeProfit,
        investmentCumulativeReturnRate:
          investmentCumulativeCostCents === 0
            ? 0
            : Math.round((moneyToCents(investmentCumulativeProfit) / investmentCumulativeCostCents) * 10000) / 100,
        ...(hasPrevious ? { netAssetsChange: subtractMoney(netAssets, previousNetAssets) } : {})
      },
      assets: assetItems,
      liabilities: liabilityItems,
      investments: investmentItems
    };
  }

  async listAnnualSnapshotSummaries(year: string, selection?: string[]): Promise<YearlySnapshotInput[]> {
    const previousDecember = `${Number(year) - 1}-12`;
    const months = selection ?? [
      previousDecember,
      ...Array.from({ length: 12 }, (_, index) => `${year}-${String(index + 1).padStart(2, "0")}`)
    ];
    const [assetMonths, liabilitySnapshots, investmentSnapshots, reviews] = await Promise.all([
      readMonthlyAssetMonths(this.prisma, months),
      this.prisma.liabilitySnapshot.findMany({
        where: { familyId: DEFAULT_FAMILY_ID, OR: months.map(validDebt) }
      }),
      this.prisma.investmentSnapshot.findMany({
        where: { familyId: DEFAULT_FAMILY_ID, month: { in: months } }
      }),
      this.prisma.monthlyReview.findMany({
        where: { familyId: DEFAULT_FAMILY_ID, month: { in: months } }
      })
    ]);
    const reviewsByMonth = new Map(reviews.map((review) => [review.month, review]));
    return months.map((month, index) => {
      const review = reviewsByMonth.get(month);
      const assets = assetMonths[index]!;
      const monthLiabilities = liabilitySnapshots.filter((snapshot) => snapshot.month === month);
      const monthInvestments = investmentSnapshots.filter((snapshot) => snapshot.month === month);
      const assetsAvailable = assets.total !== null;
      const liabilitiesAvailable = Boolean(review?.liabilitiesConfirmedAt);
      const investmentsAvailable = Boolean(review?.investmentsConfirmedAt);
      const totalAssets = assets.total ?? "0.00";
      const totalLiabilities = sumMoney(
        monthLiabilities
          .filter((row) => row.status === "active")
          .map((snapshot) => decimalToMoney(snapshot.currentBalance))
      );
      const investmentMarketValue = sumMoney(monthInvestments.map((snapshot) => decimalToMoney(snapshot.marketValue)));
      const investmentInvested = sumMoney(monthInvestments.map((snapshot) => decimalToMoney(snapshot.investedAmount)));

      return {
        month,
        ...(!selection && month === previousDecember
          ? {}
          : {
              review: {
                month,
                revision: review?.revision ?? 0,
                spending: Boolean(review?.spendingConfirmedAt),
                income: Boolean(review?.incomeConfirmedAt),
                assets: assetsAvailable,
                liabilities: Boolean(review?.liabilitiesConfirmedAt),
                investments: Boolean(review?.investmentsConfirmedAt),
                review: Boolean(review?.reviewCompletedAt)
              }
            }),
        ...(assetsAvailable ? { totalAssets } : {}),
        ...(liabilitiesAvailable ? { totalLiabilities } : {}),
        ...(assetsAvailable && liabilitiesAvailable ? { netAssets: subtractMoney(totalAssets, totalLiabilities) } : {}),
        ...(assets.cumulativeProfit !== undefined ? { assetCumulativeProfit: assets.cumulativeProfit } : {}),
        ...(investmentsAvailable
          ? {
              investmentMarketValue,
              investmentProfit: subtractMoney(investmentMarketValue, investmentInvested)
            }
          : {})
      };
    });
  }
}

function summarizeInvestmentMonths(
  items: Array<{
    month: string;
    marketValue: Prisma.Decimal;
    investedAmount: Prisma.Decimal;
    contributionAmount: Prisma.Decimal;
    redemptionAmount: Prisma.Decimal;
    realizedProfit: Prisma.Decimal;
  }>
): Array<{
  month: string;
  marketValueCents: number;
  unrealizedProfitCents: number;
  contributionCents: number;
  redemptionCents: number;
  realizedProfitCents: number;
}> {
  const byMonth = new Map<
    string,
    {
      month: string;
      marketValueCents: number;
      unrealizedProfitCents: number;
      contributionCents: number;
      redemptionCents: number;
      realizedProfitCents: number;
    }
  >();
  for (const item of items) {
    const summary = byMonth.get(item.month) ?? {
      month: item.month,
      marketValueCents: 0,
      unrealizedProfitCents: 0,
      contributionCents: 0,
      redemptionCents: 0,
      realizedProfitCents: 0
    };
    const marketValueCents = moneyToCents(decimalToMoney(item.marketValue));
    const investedAmountCents = moneyToCents(decimalToMoney(item.investedAmount));
    summary.marketValueCents += marketValueCents;
    summary.unrealizedProfitCents += marketValueCents - investedAmountCents;
    summary.contributionCents += moneyToCents(decimalToMoney(item.contributionAmount));
    summary.redemptionCents += moneyToCents(decimalToMoney(item.redemptionAmount));
    summary.realizedProfitCents += moneyToCents(decimalToMoney(item.realizedProfit));
    byMonth.set(item.month, summary);
  }
  return [...byMonth.values()].sort((left, right) => left.month.localeCompare(right.month));
}
