import { currentFinanceMonth } from "./finance-values";
import { isIncompleteMonthlyLiability } from "./obligations";
import { BadRequestException, Inject, Injectable } from "@nestjs/common";
import type {
  FinanceTransaction,
  MonthlyReviewAction,
  MonthlyReviewChange,
  MonthlyReviewDetail,
  MonthlyReviewStatus,
  RecurringCashflow
} from "@family-finance/shared";
import { calculateMonthlyCashflow, normalizeMoney } from "@family-finance/shared";
import type {
  MonthlyReviewActionInput,
  MonthlyReviewContentInput,
  RecurringCashflowInput
} from "./financial-planning.types";
import { FinanceService } from "./finance.service";
import { PrismaService } from "../prisma.service";

const DEFAULT_FAMILY_ID = "default-family";
const DEFAULT_FAMILY_NAME = "我的家庭";
const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

@Injectable()
export class FinancialPlanningService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(FinanceService) private readonly financeService: FinanceService
  ) {}

  async onModuleInit() { await this.ensureFamily(); }

  async listRecurringCashflows(): Promise<RecurringCashflow[]> {
    const rows = await this.prisma.recurringCashflow.findMany({
      where: { familyId: DEFAULT_FAMILY_ID },
      include: { category: { select: { name: true } } },
      orderBy: [{ isActive: "desc" }, { dayOfMonth: "asc" }, { createdAt: "asc" }]
    });
    return rows.map(mapRecurringCashflow);
  }

  async createRecurringCashflow(input: RecurringCashflowInput): Promise<RecurringCashflow> {
    await this.ensureFamily();
    validateRecurringCashflow(input);
    const data = await this.resolveRecurringCashflowData(input);
    const row = await this.prisma.recurringCashflow.create({
      data,
      include: { category: { select: { name: true } } }
    });
    return mapRecurringCashflow(row);
  }

  async updateRecurringCashflow(
    id: string,
    input: RecurringCashflowInput
  ): Promise<RecurringCashflow> {
    await this.ensureFamily();
    validateRecurringCashflow(input);
    const data = await this.resolveRecurringCashflowData(input);
    await this.prisma.recurringCashflow.findFirstOrThrow({
      where: { id, familyId: DEFAULT_FAMILY_ID }
    });
    const row = await this.prisma.recurringCashflow.update({
      where: { id },
      data,
      include: { category: { select: { name: true } } }
    });
    return mapRecurringCashflow(row);
  }

  async deleteRecurringCashflow(id: string): Promise<void> {
    await this.prisma.recurringCashflow.deleteMany({
      where: { id, familyId: DEFAULT_FAMILY_ID }
    });
  }

  async getMonthlyReviewDetail(month: string): Promise<MonthlyReviewDetail> {
    assertMonth(month);
    const previous = shiftMonth(month, -1);
    const [review, positions, currentTransactions, previousTransactions, staleAccounts, liabilities] =
      await Promise.all([
        this.prisma.monthlyReview.findUnique({
          where: { familyId_month: { familyId: DEFAULT_FAMILY_ID, month } },
          include: { actions: { orderBy: { createdAt: "asc" } } }
        }),
        this.financeService.getPositionComparison(month, previous),
        this.financeService.listTransactions({ month }),
        this.financeService.listTransactions({ month: previous }),
        this.prisma.account.count({
          where: {
            familyId: DEFAULT_FAMILY_ID,
            deletedAt: null,
            OR: [{ balanceRecordedAt: null }, { balanceRecordedAt: { lt: addUtcDays(new Date(), -30) } }]
          }
        }),
        this.financeService.listLiabilitiesForMonth(month)
      ]);
    const [prior, current] = positions;
    const status = current!.review!;
    const positionChanges = current?.netAssets !== undefined && prior?.netAssets !== undefined ? [
      changeRow("assets", "总资产", current.totalAssets!, prior.totalAssets!, "balance"),
      changeRow("debts", "负债余额", current.totalLiabilities!, prior.totalLiabilities!, "expense"),
      changeRow("net", "净资产", current.netAssets, prior.netAssets, "balance")
    ] : [];
    const pendingImportedTransactions = (kind: "income" | "expense") => currentTransactions.filter(
      (item) => item.kind === kind && item.source && item.source !== "manual" && !item.confirmedAt
    ).length;
    const pendingIncomeTransactions = pendingImportedTransactions("income");
    const pendingExpenseTransactions = pendingImportedTransactions("expense");
    const unclassifiedTransactions = currentTransactions.filter(
      (item) => item.categoryName === "待分类支出" || item.categoryName === "待分类收入"
    ).length;
    const incompleteLiabilities = liabilities.filter(isIncompleteMonthlyLiability).length;
    const checks = [
      { key: "income", label: "收入已确认", complete: status.income, severity: "required" as const },
      { key: "spending", label: "支出已确认", complete: status.spending, severity: "required" as const },
      { key: "assets", label: "资产已保存快照", complete: status.assets, severity: "required" as const },
      { key: "liabilities", label: "负债已保存快照", complete: status.liabilities, severity: "required" as const },
      {
        key: "pending-income-transactions",
        label: "没有待确认收入流水",
        complete: pendingIncomeTransactions === 0,
        detail: pendingIncomeTransactions ? `${pendingIncomeTransactions} 笔收入待确认` : undefined,
        severity: "warning" as const
      },
      {
        key: "pending-expense-transactions",
        label: "没有待确认支出流水",
        complete: pendingExpenseTransactions === 0,
        detail: pendingExpenseTransactions ? `${pendingExpenseTransactions} 笔支出待确认` : undefined,
        severity: "warning" as const
      },
      {
        key: "uncategorized-transactions",
        label: "没有待分类流水",
        complete: unclassifiedTransactions === 0,
        detail: unclassifiedTransactions ? `${unclassifiedTransactions} 笔流水待分类` : undefined,
        severity: "warning" as const
      },
      {
        key: "fresh-accounts",
        label: "资产余额近期已更新",
        complete: status.assets || staleAccounts === 0,
        detail: !status.assets && staleAccounts ? `${staleAccounts} 个账户超过30天未更新` : undefined,
        severity: "warning" as const
      },
      {
        key: "complete-liabilities",
        label: "负债还款信息完整",
        complete: incompleteLiabilities === 0,
        detail: incompleteLiabilities ? `${incompleteLiabilities} 笔负债缺少月供或还款日` : undefined,
        severity: "warning" as const
      }
    ];
    const requiredComplete = status.income
      && status.spending
      && status.assets
      && status.liabilities;

    return {
      month,
      state: requiredComplete && status.review ? "completed" : requiredComplete ? "ready" : "draft",
      status,
      content: {
        ...(review?.summary ? { summary: review.summary } : {}),
        ...(review?.good ? { good: review.good } : {}),
        ...(review?.improve ? { improve: review.improve } : {}),
        ...(review?.nextFocus ? { nextFocus: review.nextFocus } : {})
      },
      checks,
      changes: [...positionChanges, ...buildMonthlyChanges(
        calculateMonthlyCashflow({month, transactions:currentTransactions}),
        calculateMonthlyCashflow({month:previous, transactions:previousTransactions}),
        currentTransactions,
        previousTransactions
      )],
      actions: review?.actions.map(mapMonthlyReviewAction) ?? []
    };
  }

  async confirmMonthlyIncome(month: string): Promise<MonthlyReviewStatus> {
    assertMonth(month);
    await this.ensureMonthlyReview(month);
    await this.prisma.monthlyReview.update({
      where: { familyId_month: { familyId: DEFAULT_FAMILY_ID, month } },
      data: { incomeConfirmedAt: new Date() }
    });
    return this.financeService.getMonthlyReview(month);
  }

  async updateMonthlyReviewContent(
    month: string,
    input: MonthlyReviewContentInput
  ): Promise<MonthlyReviewDetail> {
    assertMonth(month);
    await this.ensureMonthlyReview(month);
    await this.prisma.monthlyReview.update({
      where: { familyId_month: { familyId: DEFAULT_FAMILY_ID, month } },
      data: {
        reviewCompletedAt: null, revision: { increment: 1 },
        summary: cleanText(input.summary),
        good: cleanText(input.good),
        improve: cleanText(input.improve),
        nextFocus: cleanText(input.nextFocus)
      }
    });
    return this.getMonthlyReviewDetail(month);
  }

  async completeMonthlyReview(month: string): Promise<MonthlyReviewDetail> {
    const detail = await this.getMonthlyReviewDetail(month);
    const requiredIncomplete = detail.checks.filter(
      (item) => item.severity === "required" && !item.complete
    );
    if (requiredIncomplete.length > 0) {
      throw new BadRequestException(`请先完成：${requiredIncomplete.map((item) => item.label).join("、")}`);
    }
    if (!detail.content.summary?.trim()) {
      throw new BadRequestException("请先填写本月财务总结");
    }
    const result = await this.prisma.monthlyReview.updateMany({
      where: { familyId: DEFAULT_FAMILY_ID, month, revision: detail.status.revision,
        incomeConfirmedAt: { not: null }, spendingConfirmedAt: { not: null },
        assetsConfirmedAt: { not: null }, liabilitiesConfirmedAt: { not: null } },
      data: { reviewCompletedAt: new Date() }
    });
    if (!result.count) throw new BadRequestException("月度数据已变动，请重新核对");
    return this.getMonthlyReviewDetail(month);
  }

  async reopenMonthlyReview(month: string): Promise<MonthlyReviewDetail> {
    await this.ensureMonthlyReview(month);
    await this.prisma.monthlyReview.update({
      where: { familyId_month: { familyId: DEFAULT_FAMILY_ID, month } },
      data: { reviewCompletedAt: null }
    });
    return this.getMonthlyReviewDetail(month);
  }

  async createMonthlyReviewAction(
    month: string,
    input: MonthlyReviewActionInput
  ): Promise<MonthlyReviewAction> {
    const review = await this.ensureMonthlyReview(month);
    validateAction(input);
    const action = await this.prisma.monthlyReviewAction.create({
      data: {
        familyId: DEFAULT_FAMILY_ID,
        monthlyReviewId: review.id,
        month,
        ...monthlyReviewActionData(input)
      }
    });
    return mapMonthlyReviewAction(action);
  }

  async updateMonthlyReviewAction(
    id: string,
    input: MonthlyReviewActionInput
  ): Promise<MonthlyReviewAction> {
    validateAction(input);
    await this.prisma.monthlyReviewAction.findFirstOrThrow({
      where: { id, familyId: DEFAULT_FAMILY_ID }
    });
    const action = await this.prisma.monthlyReviewAction.update({
      where: { id },
      data: monthlyReviewActionData(input)
    });
    return mapMonthlyReviewAction(action);
  }

  async deleteMonthlyReviewAction(id: string): Promise<void> {
    await this.prisma.monthlyReviewAction.deleteMany({
      where: { id, familyId: DEFAULT_FAMILY_ID }
    });
  }

  private async ensureFamily() {
    await this.prisma.family.upsert({
      where: { id: DEFAULT_FAMILY_ID },
      update: {},
      create: { id: DEFAULT_FAMILY_ID, name: DEFAULT_FAMILY_NAME }
    });
  }

  private async resolveRecurringCashflowData(input: RecurringCashflowInput) {
    const category = input.categoryId
      ? await this.prisma.category.findFirst({
          where: {
            id: input.categoryId,
            familyId: DEFAULT_FAMILY_ID,
            isActive: true
          },
          select: { kind: true, expenseNature: true }
        })
      : null;
    if (input.categoryId && !category) {
      throw new BadRequestException("关联分类不存在或已停用");
    }
    if (category && category.kind !== input.kind) {
      throw new BadRequestException("关联分类与收支类型不一致");
    }
    const expenseNature = input.kind === "expense"
      ? category?.expenseNature ?? input.expenseNature
      : undefined;
    if (input.kind === "expense" && !expenseNature) {
      throw new BadRequestException("支出周期项目必须设置支出性质");
    }
    return recurringCashflowData(input, expenseNature);
  }

  private async ensureMonthlyReview(month: string) {
    assertMonth(month);
    await this.ensureFamily();
    return this.prisma.monthlyReview.upsert({
      where: { familyId_month: { familyId: DEFAULT_FAMILY_ID, month } },
      update: {},
      create: { familyId: DEFAULT_FAMILY_ID, month },
      include: { actions: { orderBy: { createdAt: "asc" } } }
    });
  }
}

function recurringCashflowData(
  input: RecurringCashflowInput,
  expenseNature?: RecurringCashflowInput["expenseNature"]
) {
  return {
    familyId: DEFAULT_FAMILY_ID,
    name: input.name.trim(),
    kind: input.kind,
    amount: normalizeMoney(input.amount),
    dayOfMonth: input.dayOfMonth,
    memberName: cleanText(input.memberName),
    accountId: input.accountId || null,
    categoryId: input.categoryId || null,
    expenseNature: input.kind === "expense" ? expenseNature ?? null : null,
    includedThroughMonth: cleanText(input.includedThroughMonth),
    startMonth: cleanText(input.startMonth),
    endMonth: cleanText(input.endMonth),
    isActive: input.isActive ?? true
  };
}

function monthlyReviewActionData(input: MonthlyReviewActionInput) {
  return {
    title: input.title.trim(),
    ownerName: cleanText(input.ownerName),
    dueDate: input.dueDate ? new Date(`${input.dueDate}T00:00:00.000Z`) : null,
    targetAmount: input.targetAmount ? normalizeMoney(input.targetAmount) : null,
    status: input.status ?? "pending"
  };
}

function mapRecurringCashflow(row: {
  id: string;
  name: string;
  kind: string;
  amount: { toString(): string };
  dayOfMonth: number;
  memberName: string | null;
  accountId: string | null;
  categoryId: string | null;
  expenseNature: "fixed" | "necessary" | "flexible" | "goal" | null;
  includedThroughMonth: string | null;
  startMonth: string | null;
  endMonth: string | null;
  isActive: boolean;
  category?: { name: string } | null;
}): RecurringCashflow {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind as "income" | "expense",
    amount: money(row.amount),
    dayOfMonth: row.dayOfMonth,
    ...(row.memberName ? { memberName: row.memberName } : {}),
    ...(row.accountId ? { accountId: row.accountId } : {}),
    ...(row.categoryId ? { categoryId: row.categoryId } : {}),
    ...(row.category?.name ? { categoryName: row.category.name } : {}),
    ...(row.expenseNature ? { expenseNature: row.expenseNature } : {}),
    ...(row.includedThroughMonth ? { includedThroughMonth: row.includedThroughMonth } : {}),
    ...(row.startMonth ? { startMonth: row.startMonth } : {}),
    ...(row.endMonth ? { endMonth: row.endMonth } : {}),
    isActive: row.isActive
  };
}

function mapMonthlyReviewAction(row: {
  id: string;
  month: string;
  title: string;
  ownerName: string | null;
  dueDate: Date | null;
  targetAmount: { toString(): string } | null;
  status: "pending" | "completed" | "cancelled";
}): MonthlyReviewAction {
  return {
    id: row.id,
    month: row.month,
    title: row.title,
    ...(row.ownerName ? { ownerName: row.ownerName } : {}),
    ...(row.dueDate ? { dueDate: formatDate(row.dueDate) } : {}),
    ...(row.targetAmount ? { targetAmount: money(row.targetAmount) } : {}),
    status: row.status
  };
}

function buildMonthlyChanges(
  current: {
    monthlyIncome: string;
    monthlyExpense: string;
    monthlyBalance: string;
  },
  previous: {
    monthlyIncome: string;
    monthlyExpense: string;
    monthlyBalance: string;
  },
  currentTransactions: FinanceTransaction[],
  previousTransactions: FinanceTransaction[]
): MonthlyReviewChange[] {
  const changes = [
    changeRow("income", "收入", current.monthlyIncome, previous.monthlyIncome, "income"),
    changeRow("expense", "支出", current.monthlyExpense, previous.monthlyExpense, "expense"),
    changeRow("balance", "结余", current.monthlyBalance, previous.monthlyBalance, "balance")
  ];
  const currentCategories = aggregateExpenseCategories(currentTransactions);
  const previousCategories = aggregateExpenseCategories(previousTransactions);
  const categoryNames = new Set([...currentCategories.keys(), ...previousCategories.keys()]);
  const categoryChanges = [...categoryNames].map((categoryName) => {
    const currentAmount = currentCategories.get(categoryName) ?? "0.00";
    const previousAmount = previousCategories.get(categoryName) ?? "0.00";
    return changeRow(
      `category:${categoryName}`,
      `${categoryName}支出`,
      currentAmount,
      previousAmount,
      "expense"
    );
  });
  categoryChanges.sort((left, right) => Math.abs(Number(right.changeAmount)) - Math.abs(Number(left.changeAmount)));
  return [...changes, ...categoryChanges.slice(0, 3)];
}

function changeRow(
  key: string,
  label: string,
  currentAmount: string,
  previousAmount: string,
  kind: "income" | "expense" | "balance"
): MonthlyReviewChange {
  const change = Number(currentAmount) - Number(previousAmount);
  const previousValue = Number(previousAmount);
  const positive = kind === "expense" ? change < 0 : change > 0;
  return {
    key,
    label,
    currentAmount: normalizeMoney(currentAmount),
    previousAmount: normalizeMoney(previousAmount),
    changeAmount: normalizeSignedMoney(change),
    ...(previousValue === 0 ? {} : { changeRate: Math.round((change / previousValue) * 1000) / 10 }),
    tone: change === 0 ? "neutral" : positive ? "positive" : "negative"
  };
}

function aggregateExpenseCategories(transactions: FinanceTransaction[]): Map<string, string> {
  const cents = new Map<string, number>();
  for (const item of transactions) {
    if (item.kind !== "expense") continue;
    cents.set(item.categoryName, (cents.get(item.categoryName) ?? 0) + Math.round(Number(item.amount) * 100));
  }
  return new Map([...cents].map(([name, amount]) => [name, (amount / 100).toFixed(2)]));
}

function validateRecurringCashflow(input: RecurringCashflowInput) {
  if (!input.name?.trim()) throw new BadRequestException("周期项目名称不能为空");
  if (input.kind !== "income" && input.kind !== "expense") {
    throw new BadRequestException("周期项目仅支持收入或支出");
  }
  if (!Number.isFinite(Number(input.amount)) || Number(input.amount) < 0) {
    throw new BadRequestException("周期项目金额无效");
  }
  if (!Number.isInteger(input.dayOfMonth) || input.dayOfMonth < 1 || input.dayOfMonth > 31) {
    throw new BadRequestException("每月日期必须在1至31日之间");
  }
  if (input.includedThroughMonth && (!MONTH_PATTERN.test(input.includedThroughMonth) || input.includedThroughMonth > currentFinanceMonth())) {
    throw new BadRequestException("已计入余额的月份不能晚于本月");
  }
  if (input.startMonth && !MONTH_PATTERN.test(input.startMonth)) throw new BadRequestException("开始月份格式无效");
  if (input.endMonth && !MONTH_PATTERN.test(input.endMonth)) throw new BadRequestException("结束月份格式无效");
  if (input.startMonth && input.endMonth && input.startMonth > input.endMonth) {
    throw new BadRequestException("结束月份不能早于开始月份");
  }
}

function validateAction(input: MonthlyReviewActionInput) {
  if (!input.title?.trim()) throw new BadRequestException("行动内容不能为空");
  if (input.targetAmount && (!Number.isFinite(Number(input.targetAmount)) || Number(input.targetAmount) < 0)) {
    throw new BadRequestException("目标金额无效");
  }
}

function normalizeSignedMoney(value: number): string {
  const normalized = (Math.round(value * 100) / 100).toFixed(2);
  return normalized === "-0.00" ? "0.00" : normalized;
}

function money(value: { toString(): string } | string): string {
  return normalizeMoney(value.toString());
}

function cleanText(value: string | null | undefined): string | null {
  const result = value?.trim();
  return result ? result : null;
}

function assertMonth(month: string) {
  if (!MONTH_PATTERN.test(month)) throw new BadRequestException("月份格式必须为 YYYY-MM");
}

function monthStart(month: string): Date {
  const [year, monthNumber] = month.split("-").map(Number);
  return new Date(Date.UTC(year!, monthNumber! - 1, 1));
}

function shiftMonth(month: string, offset: number): string {
  const date = monthStart(month);
  date.setUTCMonth(date.getUTCMonth() + offset);
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function addUtcDays(date: Date, days: number): Date {
  return new Date(date.valueOf() + days * 86_400_000);
}

function formatDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}
