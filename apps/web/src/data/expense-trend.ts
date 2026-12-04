import type { MonthlyCategoryExpense } from "@family-finance/shared";
import { shiftMonthKey } from "../navigation";

export function buildExpenseTrend(rows: MonthlyCategoryExpense[], endMonth: string, period: number, member?: string) {
  const months = Array.from({ length: period }, (_, i) => shiftMonthKey(endMonth, i + 1 - period));
  const recordedMonths = new Set<string>();
  const categories = new Map<string, { amounts: Map<string, number>; total: number }>();
  for (const row of rows) {
    if (row.month < months[0]! || row.month > endMonth) continue;
    recordedMonths.add(row.month);
    if (member && row.memberName !== member) continue;
    const category = categories.get(row.categoryName) ?? { amounts: new Map<string, number>(), total: 0 };
    const cents = Math.round(Number(row.amount) * 100);
    category.total += cents;
    category.amounts.set(row.month, (category.amounts.get(row.month) ?? 0) + cents);
    categories.set(row.categoryName, category);
  }
  return {
    months,
    series: [...categories].sort((a, b) => b[1].total - a[1].total || a[0].localeCompare(b[0], "zh-CN"))
      .map(([name, { amounts }]) => ({
        name,
        values: months.map((month) => recordedMonths.has(month) ? (amounts.get(month) ?? 0) / 100 : null)
      }))
  };
}
