import { describe, expect, it } from "vitest";
import {
  projectCash,
  calculateEmergencyCoverageMonths,
  calculateSafeToSpend
} from "./financial-planning";

describe("financial planning", () => {
  it("does not use a later salary to fund an earlier repayment", () => {
    const result = projectCash({ liquidAmount: "1000", plannedSavings: "0", emergencyReserve: "0" }, "2026-12-01", [
      { id: "a", name: "收入", kind: "income", date: "2026-12-20", amount: "5000" },
      { id: "b", name: "还款", kind: "debt", date: "2026-12-02", amount: "3000" }
    ]);
    expect(result).toEqual({ safeToSpend: "0.00", shortfall: "2000.00", minimumDate: "2026-12-02",
      minimumBalance: "-2000.00", endingBalance: "3000.00" });
  });
  it("reserves obligations, savings and emergency funds before exposing safe spending", () => {
    expect(calculateSafeToSpend({
      liquidAmount: "80000.00",
      expectedIncome: "12000.00",
      requiredExpenses: "10000.00",
      debtPayments: "8000.00",
      plannedSavings: "5000.00",
      emergencyReserve: "50000.00"
    })).toEqual({
      safeToSpend: "19000.00",
      shortfall: "0.00"
    });
  });

  it("reports a shortfall instead of hiding a negative result", () => {
    expect(calculateSafeToSpend({
      liquidAmount: "10000.00",
      expectedIncome: "0.00",
      requiredExpenses: "9000.00",
      debtPayments: "4200.00",
      plannedSavings: "0.00",
      emergencyReserve: "0.00"
    })).toEqual({
      safeToSpend: "0.00",
      shortfall: "3200.00"
    });
  });

  it("calculates emergency coverage only when essential spending is known", () => {
    expect(calculateEmergencyCoverageMonths("50000.00", "10000.00")).toBe(5);
    expect(calculateEmergencyCoverageMonths("50000.00", "0.00")).toBeUndefined();
  });
});
