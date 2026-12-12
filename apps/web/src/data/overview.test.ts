import { describe, it, expect } from "vitest";
import { recentExpenses } from "./overview";
describe("six-month spending series", () => {
  it("shows all months across the year boundary and sums categories to cents", () => {
    const row = { month: "2025-12", categoryName: "交通", memberName: "甲", amount: "0.10" };
    const series = recentExpenses("2026-03", [
      row,
      { ...row, categoryName: "其他", amount: "0.20" },
      { ...row, month: "2025-09", amount: "1000" },
      { ...row, month: "2026-04", amount: "1000" }
    ]);
    expect(series.map((item) => item.key)).toEqual([
      "2025-10",
      "2025-11",
      "2025-12",
      "2026-01",
      "2026-02",
      "2026-03"
    ]);
    expect(series.map((item) => item.amount)).toEqual([0, 0, 0.3, 0, 0, 0]);
  });
  it("preserves an empty month as zero", () =>
    expect(recentExpenses("2026-12", []).every((item) => item.amount === 0)).toBe(true));
});
