import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { planSplit } from "./split-investment-assets";

const money = (amount: number) => new Prisma.Decimal(amount);
const familyId = "family";
const june = new Date("2020-06-30T00:00:00Z");
const july = new Date("2020-07-31T00:00:00Z");
const closedAt = new Date("2020-07-02T00:00:00Z");
const snapshot = (month: string, value: number) => ({
  month, familyId, marketValue: money(value), investedAmount: money(value - 1),
  realizedProfit: money(0), redemptionAmount: money(0), redemptionCost: money(0)
});
const active = { id: "active", familyId, deletedAt: null, name: "在持", type: "fund", profit: money(1),
  marketValue: money(30), snapshots: [snapshot("2020-06", 20), snapshot("2020-07", 30)] };
const closed = { ...active, id: "closed", name: "已关闭", deletedAt: closedAt, marketValue: money(10),
  snapshots: [snapshot("2020-06", 10)] };
const portfolio = { id: "source", familyId, currentValue: money(30), cumulativeProfit: money(1), cashBalance: money(0),
  holdings: [active, closed], snapshots: [june, july].map((date) => ({ familyId, id: date.toISOString(), date, value: money(30) })),
  monthlyProfits: [], _count: { recurringCashflows: 0 } };
const plan = (source: unknown) => planSplit(source as Parameters<typeof planSplit>[0], null, new Set());

describe("archived positions in split portfolios", () => {
  it("preserves closed positions in earlier snapshots and omits them from later balances and live profit", () => {
    const result = plan(portfolio);
    expect(result.problems).toEqual([]);
    expect(result.accounts[1]).toMatchObject({ deletedAt: closedAt, currentValue: money(0), cumulativeProfit: null });
    expect(result.balances.map((s) => [s.accountId, s.date, String(s.value)])).toEqual([
      ["asset-active", june, "20"], ["asset-closed", june, "10"], ["asset-active", july, "30"]
    ]);
    expect(result.profits.filter((p) => p.accountId === "asset-closed").map((p) => p.month)).toEqual(["2020-06"]);
  });
  it("keeps the reconciliation block when a closed position has a recorded redemption", () => {
    const redeemed = { ...closed, snapshots: [{ ...closed.snapshots[0]!, realizedProfit: money(3) }] };
    expect(plan({ ...portfolio, holdings: [active, redeemed] }).problems).toHaveLength(1);
  });
});
