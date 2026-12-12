import type { MonthlyCategoryExpense } from "@family-finance/shared";
import { shiftMonthKey } from "../navigation";

export function recentExpenses(month: string, rows: MonthlyCategoryExpense[]) {
  const totals = new Map<string, number>();
  for (const row of rows)
    totals.set(row.month, (totals.get(row.month) ?? 0) + Math.round(Number(row.amount) * 100));
  return Array.from({ length: 6 }, (_, i) => {
    const key = shiftMonthKey(month, i - 5);
    return { key, amount: (totals.get(key) ?? 0) / 100 };
  });
}
