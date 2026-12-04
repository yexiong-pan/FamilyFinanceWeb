import { describe, expect, it } from "vitest";
import { buildExpenseTrend } from "./expense-trend";

describe("monthly category spend", () => {
  const rows = [
    { month: "2025-12", memberName: "甲", categoryName: "餐饮", amount: "1.10" },
    { month: "2025-12", memberName: "乙", categoryName: "餐饮", amount: "2.20" },
    { month: "2026-02", memberName: "乙", categoryName: "交通", amount: "8.00" },
    { month: "2025-11", memberName: "甲", categoryName: "购物", amount: "9.99" }
  ];
  it("crosses year boundaries, sums members and distinguishes an unrecorded month from zero", () => {
    expect(buildExpenseTrend(rows, "2026-02", 3)).toEqual({
      months: ["2025-12", "2026-01", "2026-02"],
      series: [{ name: "交通", values: [0, null, 8] }, { name: "餐饮", values: [3.3, null, 0] }]
    });
    expect(buildExpenseTrend(rows, "2026-02", 3, "甲").series).toEqual([{ name: "餐饮", values: [1.1, null, 0] }]);
    expect(buildExpenseTrend(rows, "2026-02", 3, "丙").series).toEqual([]);
  });
});
