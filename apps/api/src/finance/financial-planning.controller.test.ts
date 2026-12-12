import { describe, expect, it, vi } from "vitest";
import { FinancialPlanningController } from "./financial-planning.controller";

describe("FinancialPlanningController", () => {
  it("lists recurring cashflows and delegates monthly review commands", async () => {
    const service = {
      listRecurringCashflows: vi.fn(async () => [{ name: "房租" }]),
      updateMonthlyReviewContent: vi.fn(async (month: string, content: unknown) => ({ month, content })),
      createMonthlyReviewAction: vi.fn(async (month: string, action: unknown) => ({ month, ...action as object }))
    };
    const controller = new FinancialPlanningController(service as never);

    await expect(controller.listRecurringCashflows()).resolves.toEqual([{ name: "房租" }]);
    await expect(controller.updateMonthlyReviewContent({
      month: "2026-07",
      summary: "本月结余改善"
    })).resolves.toEqual({
      month: "2026-07",
      content: { summary: "本月结余改善" }
    });
    await expect(controller.createMonthlyReviewAction({
      month: "2026-07",
      title: "降低弹性支出"
    })).resolves.toEqual({
      month: "2026-07",
      title: "降低弹性支出"
    });

    expect(service.updateMonthlyReviewContent).toHaveBeenCalledWith(
      "2026-07",
      { summary: "本月结余改善" }
    );
    expect(service.createMonthlyReviewAction).toHaveBeenCalledWith(
      "2026-07",
      { title: "降低弹性支出" }
    );
  });
});
