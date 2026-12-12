import type { MortgageCashflow, SafetyObligation } from "@family-finance/shared";

export function paidByMonth(rows: Array<{ date: Date; amount: { toString(): string } }>) {
  const totals: Record<string, number> = {};
  for (const row of rows) {
    const month = formatDate(row.date).slice(0, 7);
    totals[month] = (totals[month] ?? 0) + Math.round(Number(row.amount) * 100);
  }
  return totals;
}

export function buildLiabilityObligations(
  liabilities: Array<{
    id: string;
    name: string;
    mortgageId?: string;
    currentBalance?: string;
    remainingPeriods?: number;
    paidByMonth?: Record<string, number>;
    ownerName: string;
    monthlyPayment?: string;
    paymentDay?: number;
    repaymentSchedule?: string;
    status: string;
  }>,
  start: Date,
  end: Date
): SafetyObligation[] {
  return liabilities.flatMap((item) => {
    if (
      item.mortgageId ||
      item.status !== "active" ||
      item.repaymentSchedule === "flexible" ||
      !item.paymentDay ||
      !item.monthlyPayment ||
      isIncompleteMonthlyLiability(item)
    )
      return [];
    let remaining = item.currentBalance === undefined ? Infinity : Math.round(Number(item.currentBalance) * 100);
    let periods = item.remainingPeriods ?? Infinity;
    return monthlyOccurrences(item.paymentDay, start, end).flatMap((date) => {
      const key = formatDate(date);
      const paid = item.paidByMonth?.[key.slice(0, 7)] ?? 0;
      const amount = Math.min(remaining, Math.round(Number(item.monthlyPayment) * 100) - paid);
      if (amount <= 0 || periods <= 0) return [];
      remaining -= amount;
      periods--;
      return [
        {
          id: `liability:${item.id}:${key}`,
          name: item.name,
          date: key,
          kind: "debt" as const,
          amount: (amount / 100).toFixed(2),
          memberName: item.ownerName
        }
      ];
    });
  });
}

export function buildMortgageCashflowObligations(cashflows: MortgageCashflow[]): SafetyObligation[] {
  return cashflows.map((cashflow) => {
    const offset = Number(cashflow.providentFundOffset);
    const suffix = offset > 0 ? `（公积金月冲 ${cashflow.providentFundOffset}）` : "（银行卡全额支付）";
    return {
      id: `mortgage:${cashflow.mortgageId}:${cashflow.dueDate}`,
      name: `${cashflow.mortgageName}${suffix}`,
      date: cashflow.dueDate,
      kind: "debt" as const,
      amount: cashflow.selfFundAmount
    };
  });
}

export function isIncompleteMonthlyLiability(item: {
  status: string;
  repaymentSchedule?: string;
  monthlyPayment?: string;
  paymentDay?: number;
}): boolean {
  return (
    item.status === "active" &&
    (item.repaymentSchedule ?? "monthly") === "monthly" &&
    (Number(item.monthlyPayment ?? 0) <= 0 || !item.paymentDay)
  );
}

export function monthlyOccurrences(dayOfMonth: number, start: Date, end: Date): Date[] {
  const result: Date[] = [];
  let cursor = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1));
  while (cursor <= end) {
    const year = cursor.getUTCFullYear();
    const month = cursor.getUTCMonth();
    const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    const date = new Date(Date.UTC(year, month, Math.min(dayOfMonth, lastDay)));
    if (date >= start && date <= end) result.push(date);
    cursor = new Date(Date.UTC(year, month + 1, 1));
  }
  return result;
}

function formatDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}
