import { describe, expect, it } from "vitest";
import {
  cashflowFiltersForTransition,
  pageFromPath,
  pathForPage,
  pathForRoute,
  pageMenuItems,
  routeForMonthlyReview,
  routeFromPath,
  shiftMonthKey,
  urlForRoute
} from "./navigation";

describe("page navigation paths", () => {
  it("exposes the simplified product pages including mortgage", () => {
    expect(pageForPathPairs()).toEqual([
      ["report", "/report/monthly"],
      ["spending", "/spending/summary"],
      ["income", "/income/summary"],
      ["checkup", "/checkup/assets"],
      ["mortgage", "/mortgage/overview"],
      ["calendar", "/calendar/month"],
      ["health", "/health/overview"],
      ["settings", "/settings"]
    ]);
  });

  it("resolves current routes and legacy routes into the simplified pages", () => {
    expect(pageFromPath("/")).toBe("report");
    expect(pageFromPath("/report")).toBe("report");
    expect(pageFromPath("/dashboard")).toBe("report");
    expect(pageFromPath("/spending")).toBe("spending");
    expect(pageFromPath("/income")).toBe("income");
    expect(pageFromPath("/transactions")).toBe("spending");
    expect(pageFromPath("/checkup")).toBe("checkup");
    expect(pageFromPath("/accounts")).toBe("checkup");
    expect(pageFromPath("/asset-history")).toBe("checkup");
    expect(pageFromPath("/liabilities")).toBe("checkup");
    expect(pageFromPath("/investments")).toBe("checkup");
    expect(pageFromPath("/mortgage")).toBe("mortgage");
    expect(pageFromPath("/calendar")).toBe("calendar");
    expect(pageFromPath("/health")).toBe("health");
    expect(pageFromPath("/budgets")).toBe("report");
    expect(pageFromPath("/settings")).toBe("settings");
  });

  it("gives every cashflow and checkup tab a canonical route", () => {
    expect(pathForRoute({ page: "report", tab: "monthly" })).toBe("/report/monthly");
    expect(pathForRoute({ page: "report", tab: "yearly" })).toBe("/report/yearly");
    expect(pathForRoute({ page: "spending", tab: "summary" })).toBe("/spending/summary");
    expect(pathForRoute({ page: "spending", tab: "details" })).toBe("/spending/details");
    expect(pathForRoute({ page: "income", tab: "summary" })).toBe("/income/summary");
    expect(pathForRoute({ page: "income", tab: "details" })).toBe("/income/details");
    expect(pathForRoute({ page: "checkup", tab: "assets" })).toBe("/checkup/assets");
    expect(pathForRoute({ page: "checkup", tab: "safety" })).toBe("/checkup/safety");
    expect(pathForRoute({ page: "checkup", tab: "liabilities" })).toBe("/checkup/liabilities");
    expect(routeFromPath("/checkup/accounts")).toEqual({ page: "checkup", tab: "assets" });
    expect(routeFromPath("/checkup/investments")).toEqual({ page: "checkup", tab: "assets" });
    expect(pathForRoute({ page: "checkup", tab: "history" })).toBe("/checkup/history");
    expect(pathForRoute({ page: "mortgage", tab: "overview" })).toBe("/mortgage/overview");
    expect(pathForRoute({ page: "mortgage", tab: "plan" })).toBe("/mortgage/plan");
    expect(pathForRoute({ page: "mortgage", tab: "rates" })).toBe("/mortgage/rates");
    expect(pathForRoute({ page: "mortgage", tab: "provident" })).toBe("/mortgage/provident");
    expect(pathForRoute({ page: "calendar", tab: "month" })).toBe("/calendar/month");
    expect(pathForRoute({ page: "calendar", tab: "year" })).toBe("/calendar/year");
    expect(pathForRoute({ page: "calendar", tab: "events" })).toBe("/calendar/events");
    expect(pathForRoute({ page: "health", tab: "overview" })).toBe("/health/overview");
    expect(pathForRoute({ page: "health", tab: "glucose" })).toBe("/health/glucose");
    expect(pathForRoute({ page: "health", tab: "medication" })).toBe("/health/medication");
    expect(pathForRoute({ page: "health", tab: "body" })).toBe("/health/body");

    expect(routeFromPath("/spending")).toEqual({ page: "spending", tab: "summary" });
    expect(routeFromPath("/report/yearly")).toEqual({ page: "report", tab: "yearly" });
    expect(routeFromPath("/income/details")).toEqual({ page: "income", tab: "details" });
    expect(routeFromPath("/checkup/safety")).toEqual({ page: "checkup", tab: "safety" });
    expect(routeFromPath("/checkup/history")).toEqual({ page: "checkup", tab: "history" });
    expect(routeFromPath("/mortgage/rates")).toEqual({ page: "mortgage", tab: "rates" });
    expect(routeFromPath("/calendar/year")).toEqual({ page: "calendar", tab: "year" });
    expect(routeFromPath("/calendar/events")).toEqual({ page: "calendar", tab: "events" });
    expect(routeFromPath("/accounts")).toEqual({ page: "checkup", tab: "assets" });
  });

  it("falls back to the monthly report for unknown paths", () => {
    expect(pageFromPath("/unknown")).toBe("report");
    expect(pageFromPath("/accounts/extra")).toBe("report");
  });

  it("routes each monthly review item to its matching detail page", () => {
    expect(routeForMonthlyReview("income")).toEqual({ page: "income", tab: "details" });
    expect(routeForMonthlyReview("spending")).toEqual({ page: "spending", tab: "details" });
    expect(routeForMonthlyReview("assets")).toEqual({ page: "checkup", tab: "assets" });
    expect(routeForMonthlyReview("liabilities")).toEqual({ page: "checkup", tab: "liabilities" });
    expect(routeForMonthlyReview("investments")).toEqual({ page: "checkup", tab: "assets" });
  });

  it("moves to adjacent months across year boundaries", () => {
    expect(shiftMonthKey("2026-07", -1)).toBe("2026-06");
    expect(shiftMonthKey("2026-01", -1)).toBe("2025-12");
    expect(shiftMonthKey("2026-12", 1)).toBe("2027-01");
  });

  it("builds cashflow URLs with the selected month and filters", () => {
    expect(urlForRoute(
      { page: "spending", tab: "details" },
      "2026-06",
      { category: "餐饮", member: "雄哥", status: "confirmed", min: 10, max: 500 }
    )).toBe(
      "/spending/details?month=2026-06&category=%E9%A4%90%E9%A5%AE&member=%E9%9B%84%E5%93%A5&status=confirmed&min=10&max=500"
    );
  });

  it("builds calendar URLs with period and member filters", () => {
    expect(urlForRoute(
      { page: "calendar", tab: "month" },
      "2026-07",
      {},
      "member-husband"
    )).toBe("/calendar/month?month=2026-07&member=member-husband");
    expect(urlForRoute(
      { page: "calendar", tab: "year" },
      "2026-07",
      {},
      "all"
    )).toBe("/calendar/year?year=2026");
    expect(urlForRoute(
      { page: "calendar", tab: "month" },
      "2026-07",
      {},
      "all",
      "detail"
    )).toBe("/calendar/month?month=2026-07&density=detail");
  });

  it("keeps cashflow filters across months and tabs on the same page", () => {
    const filters = { category: "餐饮", status: "pending" as const };

    expect(cashflowFiltersForTransition(
      { page: "spending", tab: "details" },
      { page: "spending", tab: "summary" },
      filters
    )).toEqual(filters);
  });

  it("clears filters when moving to another main page unless explicitly supplied", () => {
    const filters = { category: "餐饮" };

    expect(cashflowFiltersForTransition(
      { page: "spending", tab: "details" },
      { page: "income", tab: "details" },
      filters
    )).toEqual({});
    expect(cashflowFiltersForTransition(
      { page: "report", tab: "monthly" },
      { page: "income", tab: "details" },
      {},
      { category: "工资薪酬" }
    )).toEqual({ category: "工资薪酬" });
  });
});

function pageForPathPairs() {
  return pageMenuItems.map((item) => [item.key, pathForPage(item.key)]);
}
