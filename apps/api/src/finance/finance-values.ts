import type { Prisma } from "@prisma/client";
import { normalizeMoney } from "@family-finance/shared";
import type { MoneyAmount } from "@family-finance/shared";
import type { CreateInvestmentHoldingInput } from "./finance.types";

export function decimalToMoney(value: Prisma.Decimal): MoneyAmount {
  return normalizeMoney(value.toString());
}

export function optionalDecimalToMoney(value: { toString(): string } | null | undefined): MoneyAmount {
  return normalizeMoney(value?.toString() ?? "0");
}

export function moneyToCents(value: MoneyAmount): number {
  const trimmed = value.trim();
  const sign = trimmed.startsWith("-") ? -1 : 1;
  const [integerPart = "0", fractionPart = ""] = trimmed.replace(/^[+-]/, "").split(".");
  return sign * (Number.parseInt(integerPart, 10) * 100 + Number.parseInt(`${fractionPart}00`.slice(0, 2), 10));
}

export function centsToMoney(cents: number): MoneyAmount {
  const sign = cents < 0 ? "-" : "";
  const absolute = Math.abs(cents);
  return `${sign}${Math.floor(absolute / 100)}.${String(absolute % 100).padStart(2, "0")}`;
}

export function sumMoney(values: MoneyAmount[]): MoneyAmount {
  return centsToMoney(values.reduce((sum, value) => sum + moneyToCents(value), 0));
}

export function addMoney(left: MoneyAmount, right: MoneyAmount): MoneyAmount {
  return centsToMoney(moneyToCents(left) + moneyToCents(right));
}

export function subtractMoney(left: MoneyAmount, right: MoneyAmount): MoneyAmount {
  return centsToMoney(moneyToCents(left) - moneyToCents(right));
}

export function monthDateWhere(month: string): { date: { gte: Date; lt: Date } } {
  const [yearPart = "1970", monthPart = "1"] = month.split("-");
  const year = Number.parseInt(yearPart, 10);
  const monthIndex = Number.parseInt(monthPart, 10) - 1;
  return {
    date: {
      gte: new Date(Date.UTC(year, monthIndex, 1)),
      lt: new Date(Date.UTC(year, monthIndex + 1, 1))
    }
  };
}

export function businessMonthEnd(month: string): Date {
  return new Date(nextMonthStart(month).getTime() - 8 * 60 * 60 * 1000);
}

export function nextMonthStart(month: string): Date {
  return monthDateWhere(month).date.lt;
}

export function currentFinanceMonth(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit"
  }).formatToParts(now);
  const year = parts.find((part) => part.type === "year")?.value;
  const monthNumber = parts.find((part) => part.type === "month")?.value;
  return `${year}-${monthNumber}`;
}

export function isCurrentMonth(month: string, now = new Date()): boolean {
  return month === currentFinanceMonth(now);
}

export function monthSnapshotDate(month: string): Date {
  const next = nextMonthStart(month);
  return new Date(next.getTime() - 24 * 60 * 60 * 1000);
}

export function previousMonth(month: string): string {
  const { gte } = monthDateWhere(month).date;
  const date = new Date(Date.UTC(gte.getUTCFullYear(), gte.getUTCMonth() - 1, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function investmentCost(input: Pick<CreateInvestmentHoldingInput, "marketValue" | "profit">): MoneyAmount {
  return centsToMoney(moneyToCents(input.marketValue) - moneyToCents(input.profit));
}

export function parseDate(date: string): Date {
  return new Date(`${date}T00:00:00.000Z`);
}

export function formatDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function startOfTodayUtc(): Date {
  return parseDate(new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai" }).format(new Date()));
}
