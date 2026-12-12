import {
  decimalToMoney,
  optionalDecimalToMoney,
  moneyToCents,
  centsToMoney,
  sumMoney,
  monthDateWhere,
  businessMonthEnd,
  nextMonthStart,
  currentFinanceMonth,
  isCurrentMonth,
  monthSnapshotDate,
  previousMonth,
  investmentCost,
  parseDate,
  formatDate,
  startOfTodayUtc
} from "./finance-values";
import { readMonthlyAssets, readMonthlyAssetMonths } from "./monthly-assets";
import { SnapshotReports } from "./snapshot-reports";
import { LiabilityLedger } from "./liability-ledger";
import { BadRequestException, ConflictException, Inject, Injectable } from "@nestjs/common";
import type {
  Prisma,
  Account as DbAccount,
  AccountTypeOption as DbAccountTypeOption,
  Budget as DbBudget,
  Category as DbCategory,
  CategoryMapping as DbCategoryMapping,
  FamilyMember,
  FinanceTransaction as DbTransaction,
  InvestmentHolding as DbHolding
} from "@prisma/client";
import { normalizeMoney } from "@family-finance/shared";
import type {
  Account,
  AccountSnapshotRecord,
  AccountTypeOption,
  AssetTrendPoint,
  Budget,
  FamilyMemberInfo,
  FinanceTransaction,
  ImportTransactionsResult,
  InvestmentHolding,
  InvestmentHoldingProfileInput,
  InvestmentRedemptionInput,
  InvestmentValuationInput,
  Liability,
  LiabilityRepaymentRecord,
  MonthlyCategoryExpense,
  MonthlyAssets,
  MonthlyAssetHistoryPeriod,
  MonthlyReviewStatus,
  MoneyAmount,
  SaveMonthlyAssetsInput
} from "@family-finance/shared";
import { PrismaService } from "../prisma.service";
import type {
  AccountTypeInput,
  Category,
  CategoryMapping,
  CategoryMappingInput,
  CategoryInput,
  CreateAccountInput,
  UpdateAccountInput,
  CreateBudgetInput,
  CreateInvestmentHoldingInput,
  CreateLiabilityInput,
  CreateTransactionInput,
  ImportTransactionsInput,
  MemberInput,
  RepayLiabilityInput
} from "./finance.types";
import type { FinanceRepository } from "./finance.repository";
import { expenseCategoryDefinitions, incomeCategoryDefinitions } from "./category-rules";
import { defaultCategoryMappings } from "./default-category-mappings";
import { importBill } from "./transaction-imports";

const DEFAULT_FAMILY_ID = "default-family";
const DEFAULT_FAMILY_NAME = "我的家庭";

const defaultMembers = [
  { id: "member-husband", name: "丈夫" },
  { id: "member-wife", name: "妻子" }
] as const;

const defaultAccountTypes = [
  { id: "account-type-bank-card", name: "银行卡" },
  { id: "account-type-cash", name: "现金" },
  { id: "account-type-alipay", name: "支付宝" },
  { id: "account-type-wechat", name: "微信" },
  { id: "account-type-fund", name: "基金" },
  { id: "account-type-stock", name: "股票" },
  { id: "account-type-other", name: "其他" }
] as const;

const defaultCategories = [
  ...expenseCategoryDefinitions.map((category, index) => ({
    id: `category-expense-${index + 1}`,
    ...category,
    kind: "expense" as const
  })),
  ...incomeCategoryDefinitions.map((category, index) => ({
    id: `category-income-${index + 1}`,
    ...category,
    kind: "income" as const
  }))
] as const;

@Injectable()
export class PrismaFinanceRepository implements FinanceRepository {
  private baseDataReady?: Promise<void>;

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(LiabilityLedger) private readonly debts = new LiabilityLedger(prisma)
  ) {}

  async onModuleInit() {
    await this.ensureBaseData();
  }

  async ensureBaseData(): Promise<void> {
    this.baseDataReady ??= this.createBaseData().catch((error: unknown) => {
      this.baseDataReady = undefined;
      throw error;
    });
    await this.baseDataReady;
  }

  async listMembers(): Promise<string[]> {
    await this.ensureBaseData();
    const members = await this.prisma.familyMember.findMany({
      where: { familyId: DEFAULT_FAMILY_ID, archivedAt: null },
      orderBy: { createdAt: "asc" }
    });
    return sortByDefaultMemberOrder(members).map((member) => member.name);
  }

  async listFamilyMembers(archived = false): Promise<FamilyMemberInfo[]> {
    await this.ensureBaseData();
    const members = await this.prisma.familyMember.findMany({
      where: { familyId: DEFAULT_FAMILY_ID, archivedAt: archived ? { not: null } : null },
      orderBy: { createdAt: "asc" }
    });
    return sortByDefaultMemberOrder(members).map(mapMember);
  }

  async createMember(input: MemberInput): Promise<FamilyMemberInfo> {
    await this.ensureBaseData();
    const member = await this.prisma.familyMember.create({
      data: { familyId: DEFAULT_FAMILY_ID, name: input.name, icon: input.icon ?? null, role: "MEMBER" }
    });
    return mapMember(member);
  }

  async updateMember(id: string, input: MemberInput): Promise<FamilyMemberInfo> {
    await this.ensureBaseData();
    const member = await this.prisma.$transaction(async (tx) => {
      const before = await tx.familyMember.findFirstOrThrow({ where: { id, familyId: DEFAULT_FAMILY_ID } });
      const name = input.name.trim();
      if (!name) throw new BadRequestException("请填写成员姓名");
      const where = { familyId: DEFAULT_FAMILY_ID, ownerName: before.name };
      if (name !== before.name) {
        await tx.account.updateMany({ where, data: { ownerName: name } });
        await tx.liability.updateMany({ where, data: { ownerName: name } });
        await tx.monthlyReviewAction.updateMany({ where, data: { ownerName: name } });
        await tx.recurringCashflow.updateMany({
          where: { familyId: DEFAULT_FAMILY_ID, memberName: before.name },
          data: { memberName: name }
        });
      }
      return tx.familyMember.update({ where: { id }, data: { name, icon: input.icon ?? null } });
    });
    return mapMember(member);
  }

  async deleteMember(id: string): Promise<void> {
    await this.ensureBaseData();
    await this.prisma.$transaction(
      async (tx) => {
        const member = await tx.familyMember.findFirstOrThrow({
          where: { id, familyId: DEFAULT_FAMILY_ID, archivedAt: null }
        });
        if (
          member.role === "OWNER" &&
          member.userId &&
          !(await tx.familyMember.count({
            where: {
              id: { not: id },
              familyId: DEFAULT_FAMILY_ID,
              role: "OWNER",
              archivedAt: null,
              user: { isActive: true }
            }
          }))
        )
          throw new ConflictException("请保留至少一位已绑定登录账号的管理员");
        if (member.userId) await tx.authSession.deleteMany({ where: { userId: member.userId } });
        await tx.authInvitation.updateMany({ where: { memberId: id, usedAt: null }, data: { usedAt: new Date() } });
        await tx.familyMember.update({ where: { id }, data: { archivedAt: new Date() } });
      },
      { isolationLevel: "Serializable" }
    );
  }

  async restoreMember(id: string): Promise<void> {
    await this.prisma.familyMember.update({ where: { id, familyId: DEFAULT_FAMILY_ID }, data: { archivedAt: null } });
  }

  async listAccountTypes(): Promise<AccountTypeOption[]> {
    await this.ensureBaseData();
    const [accountTypes, accounts] = await Promise.all([
      this.prisma.accountTypeOption.findMany({
        where: { familyId: DEFAULT_FAMILY_ID },
        orderBy: { createdAt: "asc" }
      }),
      this.prisma.account.findMany({
        where: { familyId: DEFAULT_FAMILY_ID, deletedAt: null },
        select: { type: true }
      })
    ]);
    const known = new Set(accountTypes.map((type) => type.name));
    const missingAccountTypes = [...new Set(accounts.map((account) => account.type))]
      .filter((name) => name && !known.has(name))
      .map((name) => ({
        id: `account-type-derived-${name}`,
        name,
        isDefault: false,
        isActive: true
      }));
    return sortByDefaultAccountTypeOrder([
      ...accountTypes.filter((type) => type.isActive).map(mapAccountType),
      ...missingAccountTypes
    ]);
  }

  async createAccountType(input: AccountTypeInput): Promise<AccountTypeOption> {
    await this.ensureBaseData();
    const name = normalizeAccountTypeName(input.name);
    const accountType = await this.prisma.accountTypeOption.upsert({
      where: { familyId_name: { familyId: DEFAULT_FAMILY_ID, name } },
      create: { familyId: DEFAULT_FAMILY_ID, name, isDefault: false, isActive: true },
      update: { isActive: true }
    });
    return mapAccountType(accountType);
  }

  async updateAccountType(id: string, input: AccountTypeInput): Promise<AccountTypeOption> {
    await this.ensureBaseData();
    const accountType = await this.prisma.accountTypeOption.update({
      where: { id },
      data: { name: normalizeAccountTypeName(input.name) }
    });
    return mapAccountType(accountType);
  }

  async deleteAccountType(id: string): Promise<void> {
    await this.ensureBaseData();
    await this.prisma.accountTypeOption.update({ where: { id }, data: { isActive: false } });
  }

  async listCategories(): Promise<Category[]> {
    await this.ensureBaseData();
    const categories = await this.prisma.category.findMany({
      where: { familyId: DEFAULT_FAMILY_ID, isActive: true },
      orderBy: { createdAt: "asc" }
    });
    return sortByDefaultCategoryOrder(categories).map(mapCategory);
  }

  async createCategory(input: CategoryInput): Promise<Category> {
    await this.ensureBaseData();
    // Reactivate instead of failing if a same-name category was deactivated before.
    const category = await this.prisma.category.upsert({
      where: {
        familyId_name_kind: { familyId: DEFAULT_FAMILY_ID, name: input.name, kind: input.kind }
      },
      create: {
        familyId: DEFAULT_FAMILY_ID,
        name: input.name,
        kind: input.kind,
        note: input.note,
        expenseNature: input.kind === "expense" ? (input.expenseNature ?? null) : null,
        isDefault: false,
        isActive: true
      },
      update: {
        isActive: true,
        note: input.note,
        expenseNature: input.kind === "expense" ? (input.expenseNature ?? null) : null
      }
    });
    return mapCategory(category);
  }

  async updateCategory(id: string, input: CategoryInput): Promise<Category> {
    await this.ensureBaseData();
    const category = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.category.update({
        where: { id },
        data: {
          name: input.name,
          kind: input.kind,
          note: input.note ?? null,
          expenseNature: input.kind === "expense" ? (input.expenseNature ?? null) : null
        }
      });
      await Promise.all([
        tx.financeTransaction.updateMany({
          where: { familyId: DEFAULT_FAMILY_ID, categoryId: id },
          data: { categoryName: input.name }
        }),
        tx.budget.updateMany({
          where: { familyId: DEFAULT_FAMILY_ID, categoryId: id },
          data: { categoryName: input.name }
        })
      ]);
      return updated;
    });
    return mapCategory(category);
  }

  async deleteCategory(id: string): Promise<void> {
    await this.ensureBaseData();
    await this.prisma.category.update({ where: { id }, data: { isActive: false } });
  }

  async listCategoryMappings(): Promise<CategoryMapping[]> {
    await this.ensureBaseData();
    const mappings = await this.prisma.categoryMapping.findMany({
      where: { familyId: DEFAULT_FAMILY_ID },
      include: { targetCategory: { select: { name: true } } },
      orderBy: [{ source: "asc" }, { kind: "asc" }, { sourceCategory: "asc" }]
    });
    return mappings.map(mapCategoryMapping);
  }

  async createCategoryMapping(input: CategoryMappingInput): Promise<CategoryMapping> {
    await this.ensureBaseData();
    const mapping = await this.prisma.categoryMapping.upsert({
      where: {
        familyId_source_kind_sourceCategory: {
          familyId: DEFAULT_FAMILY_ID,
          source: input.source,
          kind: input.kind,
          sourceCategory: input.sourceCategory
        }
      },
      create: { familyId: DEFAULT_FAMILY_ID, ...input },
      update: { targetCategoryId: input.targetCategoryId },
      include: { targetCategory: { select: { name: true } } }
    });
    return mapCategoryMapping(mapping);
  }

  async updateCategoryMapping(id: string, input: CategoryMappingInput): Promise<CategoryMapping> {
    await this.ensureBaseData();
    const mapping = await this.prisma.categoryMapping.update({
      where: { id },
      data: input,
      include: { targetCategory: { select: { name: true } } }
    });
    return mapCategoryMapping(mapping);
  }

  async deleteCategoryMapping(id: string): Promise<void> {
    await this.ensureBaseData();
    await this.prisma.categoryMapping.delete({ where: { id } });
  }

  async listAccounts(): Promise<Account[]> {
    await this.ensureBaseData();
    const accounts = await this.prisma.account.findMany({
      where: { familyId: DEFAULT_FAMILY_ID, deletedAt: null },
      orderBy: { createdAt: "asc" }
    });
    return accounts.map(mapAccount);
  }

  async listAccountsForMonth(month: string): Promise<Account[]> {
    await this.ensureBaseData();
    if (isCurrentMonth(month)) return this.listAccounts();
    const monthEnd = businessMonthEnd(month);
    const snapshotDate = monthSnapshotDate(month);
    const [accounts, snapshots] = await Promise.all([
      this.prisma.account.findMany({
        where: {
          familyId: DEFAULT_FAMILY_ID,
          OR: [
            { createdAt: { lt: monthEnd }, OR: [{ deletedAt: null }, { deletedAt: { gte: monthEnd } }] },
            { legacyPortfolioId: { not: null }, snapshots: { some: { date: snapshotDate } } },
            { convertedAssets: { some: {} }, snapshots: { some: { date: snapshotDate } } }
          ]
        },
        orderBy: { createdAt: "asc" },
        include: { monthlyProfits: { where: { month }, select: { value: true } } }
      }),
      this.prisma.accountSnapshot.findMany({
        where: { familyId: DEFAULT_FAMILY_ID, date: snapshotDate },
        orderBy: { date: "asc" }
      })
    ]);

    const snapshotForMonthByAccount = new Map(
      snapshots
        .filter((snapshot) => snapshot.date.getTime() === snapshotDate.getTime())
        .map((snapshot) => [snapshot.accountId, snapshot])
    );
    return accounts.map((account) => {
      const snapshot = snapshotForMonthByAccount.get(account.id);
      const monthlySnapshot = snapshot;
      const profit = account.monthlyProfits[0]?.value;
      return {
        ...mapAccount(account),
        currentValue: snapshot ? decimalToMoney(snapshot.value) : "0.00",
        balanceAsOf: snapshot?.date.toISOString().slice(0,10),
        balanceRecordedAt: snapshot?.recordedAt?.toISOString(),
        cumulativeProfit: profit === undefined ? undefined : decimalToMoney(profit),
        cashBalance:
          snapshot?.cashBalance === null || snapshot?.cashBalance === undefined
            ? "0.00"
            : decimalToMoney(snapshot.cashBalance),
        snapshotStatus: monthlySnapshot ? "available" : "missing"
      };
    });
  }

  async getMonthlyAssets(month: string): Promise<MonthlyAssets> {
    await this.ensureBaseData();
    return this.prisma.$transaction((tx) => readMonthlyAssets(tx, month), { isolationLevel: "RepeatableRead" });
  }

  async getMonthlyAssetHistory(end: string, period: MonthlyAssetHistoryPeriod): Promise<MonthlyAssets[]> {
    await this.ensureBaseData();
    const months = [end];
    while (months.length < period) months.unshift(previousMonth(months[0]!));
    return this.prisma.$transaction((tx) => readMonthlyAssetMonths(tx, months), { isolationLevel: "RepeatableRead" });
  }

  async saveMonthlyAssets({ month, savedAt, balances }: SaveMonthlyAssetsInput): Promise<MonthlyAssets> {
    if (month > currentFinanceMonth()) throw new BadRequestException("未来月份还不能盘点");
    await this.ensureBaseData();
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const current = await readMonthlyAssets(tx, month);
          if (current.savedAt !== savedAt) {
            throw new ConflictException("该月资产已有更新，请刷新后重新核对");
          }
          const accountIds = new Set(balances.map(({ accountId }) => accountId));
          const recordableAccounts = current.accounts.filter((account) => account.recordable !== false);
          if (
            recordableAccounts.length !== accountIds.size ||
            recordableAccounts.some(({ id }) => !accountIds.has(id))
          ) {
            throw new ConflictException("账户列表已变化，请刷新后重新核对");
          }
          const date = monthSnapshotDate(month);
          const recordedAt = new Date();
          for (const { accountId, value: balance, cumulativeProfit } of balances) {
            const value = normalizeMoney(balance);
            await tx.accountSnapshot.upsert({
              where: { accountId_date: { accountId, date } },
              create: { familyId: DEFAULT_FAMILY_ID, accountId, date, value },
              update: { value }
            });
            if (isCurrentMonth(month, recordedAt)) {
              await tx.account.updateMany({
                where: { id: accountId, familyId: DEFAULT_FAMILY_ID, deletedAt: null },
                data: { currentValue: value, balanceRecordedAt: recordedAt, cumulativeProfit }
              });
            }
            if (cumulativeProfit === null) {
              await tx.accountMonthlyProfit.deleteMany({ where: { accountId, month } });
            } else if (cumulativeProfit !== undefined) {
              const value = normalizeMoney(cumulativeProfit);
              await tx.accountMonthlyProfit.upsert({
                where: { accountId_month: { accountId, month } },
                create: { accountId, month, value },
                update: { value }
              });
            }
          }
          const assetsConfirmedAt = new Date(Math.max(Date.now(), savedAt ? Date.parse(savedAt) + 1 : 0));
          await tx.monthlyReview.upsert({
            where: { familyId_month: { familyId: DEFAULT_FAMILY_ID, month } },
            create: { familyId: DEFAULT_FAMILY_ID, month, assetsConfirmedAt },
            update: { assetsConfirmedAt, reviewCompletedAt: null, revision: { increment: 1 } }
          });
          return readMonthlyAssets(tx, month);
        },
        { isolationLevel: "Serializable" }
      );
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && (error.code === "P2034" || error.code === "P2002")) {
        throw new ConflictException("该月资产已有更新，请刷新后重新核对");
      }
      throw error;
    }
  }

  async createAccount(input: CreateAccountInput): Promise<Account> {
    await this.ensureBaseData();
    const account = await this.prisma.account.create({
      data: {
        familyId: DEFAULT_FAMILY_ID,
        name: input.name,
        type: normalizeLegacyAccountType(input.type),
        purpose: input.purpose ?? inferAssetPurpose(input.type),
        ownerName: input.ownerName,
        currentValue: normalizeMoney(input.currentValue),
        balanceRecordedAt: new Date(),
        cumulativeProfit: input.cumulativeProfit == null ? null : normalizeMoney(input.cumulativeProfit),
        cashBalance: normalizeMoney(input.cashBalance ?? "0"),
        note: input.note
      }
    });
    await this.snapshotAccount(
      account.id,
      decimalToMoney(account.currentValue),
      optionalDecimalToMoney(account.cashBalance)
    );
    return mapAccount(account);
  }

  async listAssetTrend(): Promise<AssetTrendPoint[]> {
    await this.ensureBaseData();
    const [snapshots, accounts] = await Promise.all([
      this.prisma.accountSnapshot.findMany({
        where: { familyId: DEFAULT_FAMILY_ID },
        orderBy: { date: "asc" }
      }),
      this.prisma.account.findMany({
        where: { familyId: DEFAULT_FAMILY_ID, OR: [{ deletedAt: null }, { convertedAssets: { some: {} } }] }
      })
    ]);
    const activeAccounts = accounts.filter((account) => !account.deletedAt);
    const liveIds = new Set(activeAccounts.map((account) => account.id));
    const sourceByAsset = new Map(
      accounts.filter((account) => account.legacyPortfolioId).map((account) => [account.id, account.legacyPortfolioId!])
    );
    const archivedPortfolios = new Set(accounts.filter((account) => account.deletedAt).map((account) => account.id));
    const usePortfolioTotal = new Set<string>();
    const dates = [...new Set(snapshots.map((snapshot) => formatDate(snapshot.date)))];
    const latestCentsByAccount = new Map<string, number>();
    const points: AssetTrendPoint[] = [];
    let cursor = 0;
    for (const date of dates) {
      while (cursor < snapshots.length && formatDate(snapshots[cursor]!.date) === date) {
        const snapshot = snapshots[cursor]!;
        if (archivedPortfolios.has(snapshot.accountId)) usePortfolioTotal.add(snapshot.accountId);
        const source = sourceByAsset.get(snapshot.accountId);
        if (source) usePortfolioTotal.delete(source);
        latestCentsByAccount.set(snapshot.accountId, moneyToCents(decimalToMoney(snapshot.value)));
        cursor += 1;
      }
      let totalCents = 0;
      for (const [accountId, cents] of latestCentsByAccount) {
        if (
          usePortfolioTotal.has(accountId) ||
          (liveIds.has(accountId) && !usePortfolioTotal.has(sourceByAsset.get(accountId) ?? ""))
        ) {
          totalCents += cents;
        }
      }
      points.push({ date, totalAssets: centsToMoney(totalCents) });
    }
    // Always anchor the series to today's live total so the chart matches the
    // dashboard metric, even for accounts created before snapshotting existed.
    const today = formatDate(startOfTodayUtc());
    const currentCents = activeAccounts.reduce(
      (sum, account) => sum + moneyToCents(decimalToMoney(account.currentValue)),
      0
    );
    const todayPoint = points.find((point) => point.date === today);
    if (todayPoint) {
      todayPoint.totalAssets = centsToMoney(currentCents);
    } else {
      points.push({ date: today, totalAssets: centsToMoney(currentCents) });
    }
    return points;
  }

  private async snapshotAccount(
    accountId: string,
    value: MoneyAmount,
    cashBalance: MoneyAmount,
    date = startOfTodayUtc()
  ): Promise<void> {
    const month = formatDate(date).slice(0, 7);
    if (date.getTime() === monthSnapshotDate(month).getTime()) {
      const review = await this.prisma.monthlyReview.findUnique({
        where: { familyId_month: { familyId: DEFAULT_FAMILY_ID, month } },
        select: { assetsConfirmedAt: true }
      });
      if (review?.assetsConfirmedAt) return;
    }
    await this.prisma.accountSnapshot.upsert({
      where: { accountId_date: { accountId, date } },
      create: {
        familyId: DEFAULT_FAMILY_ID,
        accountId,
        date,
        value: normalizeMoney(value),
        cashBalance: normalizeMoney(cashBalance)
      },
      update: { value: normalizeMoney(value), cashBalance: normalizeMoney(cashBalance) }
    });
  }

  async listTransactions(filter: { month?: string } = {}): Promise<FinanceTransaction[]> {
    await this.ensureBaseData();
    const dateWhere = filter.month ? monthDateWhere(filter.month) : {};
    const transactions = await this.prisma.financeTransaction.findMany({
      where: {
        familyId: DEFAULT_FAMILY_ID,
        deletedAt: null,
        ...dateWhere
      },
      include: { category: { select: { name: true } }, member: { select: { name: true } } },
      orderBy: [{ date: "asc" }, { createdAt: "asc" }]
    });
    return transactions.map(mapTransaction);
  }

  async listMonthlyCategoryExpenses(endMonth: string): Promise<MonthlyCategoryExpense[]> {
    await this.ensureBaseData();
    const end = nextMonthStart(endMonth);
    const start = new Date(end);
    start.setUTCFullYear(start.getUTCFullYear() - 1);
    return this.prisma.$queryRaw<MonthlyCategoryExpense[]>`
      SELECT to_char(t.date, 'YYYY-MM') AS month, COALESCE(m.name, t."memberName") AS "memberName",
             COALESCE(c.name, t."categoryName") AS "categoryName", SUM(t.amount)::text AS amount
      FROM "FinanceTransaction" t
      LEFT JOIN "FamilyMember" m ON m.id = t."memberId"
      LEFT JOIN "Category" c ON c.id = t."categoryId" AND c."familyId" = t."familyId"
      WHERE t."familyId" = ${DEFAULT_FAMILY_ID} AND t."deletedAt" IS NULL AND t.kind = 'expense'
        AND t.date >= ${start} AND t.date < ${end}
      GROUP BY 1, 2, 3
      ORDER BY 1, 2, 3
    `;
  }

  async listTransactionsPage(filter: import("@family-finance/shared").TransactionPageFilter) {
    await this.ensureBaseData();
    const where: Prisma.FinanceTransactionWhereInput = {
      familyId: DEFAULT_FAMILY_ID,
      deletedAt: null,
      ...monthDateWhere(filter.month),
      kind: filter.kind,
      ...(filter.category ? { categoryName: filter.category } : {}),
      ...(filter.member
        ? { OR: [{ member: { name: filter.member } }, { memberId: null, memberName: filter.member }] }
        : {}),
      ...(filter.status === "pending" ? { confirmedAt: null } : {}),
      ...(filter.status === "confirmed" ? { confirmedAt: { not: null } } : {}),
      ...(filter.expenseNature ? { category: { expenseNature: filter.expenseNature } } : {}),
      ...(filter.min !== undefined || filter.max !== undefined
        ? {
            amount: {
              ...(filter.min === undefined ? {} : { gte: normalizeMoney(String(filter.min)) }),
              ...(filter.max === undefined ? {} : { lte: normalizeMoney(String(filter.max)) })
            }
          }
        : {})
    };
    const direction: Prisma.SortOrder = filter.sortOrder === "asc" ? "asc" : "desc";
    const orderBy: Prisma.FinanceTransactionOrderByWithRelationInput[] =
      filter.sortBy === "amount"
        ? [{ amount: direction }, { date: "desc" }, { createdAt: "desc" }]
        : [{ date: direction }, { createdAt: direction }];
    const [items, total, aggregate] = await Promise.all([
      this.prisma.financeTransaction.findMany({
        where,
        include: { category: { select: { name: true } }, member: { select: { name: true } } },
        orderBy,
        skip: (filter.page - 1) * filter.pageSize,
        take: filter.pageSize
      }),
      this.prisma.financeTransaction.count({ where }),
      this.prisma.financeTransaction.aggregate({ where, _sum: { amount: true } })
    ]);
    return {
      items: items.map(mapTransaction),
      total,
      totalAmount: aggregate._sum.amount === null ? "0.00" : decimalToMoney(aggregate._sum.amount)
    };
  }

  async listTransactionsForYear(year: string): Promise<FinanceTransaction[]> {
    await this.ensureBaseData();
    const start = new Date(`${year}-01-01T00:00:00.000Z`);
    const end = new Date(`${Number(year) + 1}-01-01T00:00:00.000Z`);
    const transactions = await this.prisma.financeTransaction.findMany({
      where: {
        familyId: DEFAULT_FAMILY_ID,
        deletedAt: null,
        date: { gte: start, lt: end }
      },
      include: { category: { select: { name: true } }, member: { select: { name: true } } },
      orderBy: [{ date: "asc" }, { createdAt: "asc" }]
    });
    return transactions.map(mapTransaction);
  }

  // Transactions are an independent ledger: by product decision they do NOT
  // adjust account balances (account values are maintained manually).
  async createTransaction(input: CreateTransactionInput): Promise<FinanceTransaction> {
    await this.ensureBaseData();
    if (input.accountId) {
      await this.prisma.account.findFirstOrThrow({
        where: { id: input.accountId, familyId: DEFAULT_FAMILY_ID, deletedAt: null }
      });
    }
    const category = await this.prisma.category.findFirst({
      where: { familyId: DEFAULT_FAMILY_ID, name: input.categoryName, kind: input.kind }
    });
    const transaction = await this.prisma.financeTransaction.create({
      data: {
        familyId: DEFAULT_FAMILY_ID,
        accountId: input.accountId ?? null,
        categoryId: category?.id,
        date: parseDate(input.date),
        kind: input.kind,
        categoryName: input.categoryName,
        memberName: input.memberName,
        amount: normalizeMoney(input.amount),
        note: input.note,
        source: "manual",
        confirmedAt: new Date()
      }
    });
    return mapTransaction(transaction);
  }

  async listBudgets(month?: string): Promise<Budget[]> {
    await this.ensureBaseData();
    const budgets = await this.prisma.budget.findMany({
      where: {
        familyId: DEFAULT_FAMILY_ID,
        ...(month ? { month } : {})
      },
      orderBy: { createdAt: "asc" }
    });
    return budgets.map(mapBudget);
  }

  async createBudget(input: CreateBudgetInput): Promise<Budget> {
    await this.ensureBaseData();
    const category = await this.prisma.category.findFirst({
      where: {
        familyId: DEFAULT_FAMILY_ID,
        name: input.categoryName,
        kind: "expense"
      }
    });
    const budget = await this.prisma.budget.upsert({
      where: {
        familyId_month_categoryName: {
          familyId: DEFAULT_FAMILY_ID,
          month: input.month,
          categoryName: input.categoryName
        }
      },
      create: {
        familyId: DEFAULT_FAMILY_ID,
        categoryId: category?.id,
        month: input.month,
        categoryName: input.categoryName,
        limitAmount: normalizeMoney(input.limitAmount)
      },
      update: {
        categoryId: category?.id,
        limitAmount: normalizeMoney(input.limitAmount)
      }
    });
    return mapBudget(budget);
  }

  async listHoldings(): Promise<InvestmentHolding[]> {
    await this.ensureBaseData();
    const holdings = await this.prisma.investmentHolding.findMany({
      where: { familyId: DEFAULT_FAMILY_ID, deletedAt: null },
      orderBy: { createdAt: "asc" }
    });
    return holdings.map(mapHolding);
  }

  async listHoldingsForMonth(month: string): Promise<InvestmentHolding[]> {
    await this.ensureBaseData();
    if (isCurrentMonth(month)) return this.listHoldings();
    const [holdings, snapshots] = await Promise.all([
      this.prisma.investmentHolding.findMany({
        where: { familyId: DEFAULT_FAMILY_ID, deletedAt: null, createdAt: { lt: businessMonthEnd(month) } },
        orderBy: { createdAt: "asc" }
      }),
      this.prisma.investmentSnapshot.findMany({
        where: { familyId: DEFAULT_FAMILY_ID, month }
      })
    ]);
    const snapshotByHolding = new Map(snapshots.map((snapshot) => [snapshot.holdingId, snapshot]));
    return holdings.map((holding) => {
      const snapshot = snapshotByHolding.get(holding.id);
      if (!snapshot) return { ...mapHolding(holding), snapshotStatus: "missing" };
      const marketValue = decimalToMoney(snapshot.marketValue);
      const investedAmount = decimalToMoney(snapshot.investedAmount);
      return {
        ...mapHolding(holding),
        marketValue,
        investedAmount,
        profit: centsToMoney(moneyToCents(marketValue) - moneyToCents(investedAmount)),
        snapshotStatus: "available"
      };
    });
  }

  async createHolding(input: CreateInvestmentHoldingInput): Promise<InvestmentHolding> {
    await this.ensureBaseData();
    const holding = await this.prisma.$transaction(async (tx) => {
      const created = await tx.investmentHolding.create({
        data: {
          familyId: DEFAULT_FAMILY_ID,
          accountId: input.accountId,
          name: input.name,
          code: input.code?.trim() ?? "",
          type: input.type,
          marketValue: normalizeMoney(input.marketValue),
          investedAmount: normalizeMoney(input.investedAmount ?? investmentCost(input)),
          profit: normalizeMoney(input.profit),
          note: input.note
        }
      });
      await syncInvestmentAccountValue(tx, input.accountId);
      return created;
    });
    return mapHolding(holding);
  }

  async listLiabilities(): Promise<Liability[]> {
    await this.ensureBaseData();
    return this.debts.listLiabilities();
  }

  async listLiabilitiesForMonth(month: string): Promise<Liability[]> {
    await this.ensureBaseData();
    return this.debts.listLiabilitiesForMonth(month);
  }

  async createLiability(input: CreateLiabilityInput): Promise<Liability> {
    await this.ensureBaseData();
    return this.debts.createLiability(input);
  }

  async updateAccount(id: string, input: UpdateAccountInput, month?: string): Promise<Account> {
    await this.ensureBaseData();
    const correctHistoricalSnapshot = Boolean(month && !isCurrentMonth(month));
    const currentValue = normalizeMoney(input.currentValue);
    const cashBalance = normalizeMoney(input.cashBalance ?? "0");
    const account = await this.prisma.account.update({
      where: { id },
      data: {
        name: input.name,
        type: normalizeLegacyAccountType(input.type),
        purpose: input.purpose ?? inferAssetPurpose(input.type),
        ownerName: input.ownerName,
        ...(correctHistoricalSnapshot
          ? {}
          : {
              currentValue,
              cashBalance,
              balanceRecordedAt: new Date(),
              ...(input.cumulativeProfit === undefined
                ? {}
                : {
                    cumulativeProfit: input.cumulativeProfit === null ? null : normalizeMoney(input.cumulativeProfit)
                  })
            }),
        note: input.note ?? null
      }
    });
    if (correctHistoricalSnapshot && month) {
      await this.prisma.$transaction(async (tx) => {
        await tx.accountSnapshot.upsert({
          where: { accountId_date: { accountId: id, date: monthSnapshotDate(month) } },
          create: {
            familyId: DEFAULT_FAMILY_ID,
            accountId: id,
            date: monthSnapshotDate(month),
            value: currentValue,
            cashBalance
          },
          update: { value: currentValue, cashBalance }
        });
        await tx.monthlyReview.upsert({
          where: { familyId_month: { familyId: DEFAULT_FAMILY_ID, month } },
          create: { familyId: DEFAULT_FAMILY_ID, month, assetsConfirmedAt: new Date() },
          update: { assetsConfirmedAt: new Date() }
        });
      });
    }
    return mapAccount(account);
  }

  async snapshotAllAccounts(month?: string): Promise<{ date: string; count: number }> {
    await this.ensureBaseData();
    if (month) {
      if (!isCurrentMonth(month)) throw new BadRequestException("请在对应月份录入或更正资产余额");
      const recorded = await this.getMonthlyAssets(month);
      const date = formatDate(monthSnapshotDate(month));
      if (recorded.savedAt) return { date, count: recorded.accounts.filter(({ balance }) => balance !== null).length };
      const accounts = await this.listAccounts();
      if (!accounts.length) return { date, count: 0 };
      const result = await this.saveMonthlyAssets({
        month,
        savedAt: null,
        balances: accounts.map(({ id, currentValue }) => ({ accountId: id, value: currentValue }))
      });
      return { date, count: result.accounts.length };
    }
    const accounts = await this.prisma.account.findMany({
      where: { familyId: DEFAULT_FAMILY_ID, deletedAt: null }
    });
    const date = startOfTodayUtc();
    await Promise.all(
      accounts.map((account) =>
        this.snapshotAccount(
          account.id,
          decimalToMoney(account.currentValue),
          optionalDecimalToMoney(account.cashBalance),
          date
        )
      )
    );
    return { date: formatDate(date), count: accounts.length };
  }

  async listAccountSnapshots(accountId: string): Promise<{ date: string; value: MoneyAmount }[]> {
    await this.ensureBaseData();
    const snapshots = await this.prisma.accountSnapshot.findMany({
      where: { accountId, familyId: DEFAULT_FAMILY_ID },
      orderBy: { date: "asc" }
    });
    return snapshots.map((s) => ({ date: formatDate(s.date), value: decimalToMoney(s.value) }));
  }

  async listAllSnapshots(filter?: {
    accountId?: string;
    from?: string;
    to?: string;
  }): Promise<AccountSnapshotRecord[]> {
    await this.ensureBaseData();
    const where: Prisma.AccountSnapshotWhereInput = { familyId: DEFAULT_FAMILY_ID };
    if (filter?.accountId) where.accountId = filter.accountId;
    if (filter?.from || filter?.to) {
      where.date = {};
      if (filter?.from) where.date.gte = parseDate(filter.from);
      if (filter?.to) where.date.lte = parseDate(filter.to);
    }
    const [snapshots, accounts] = await Promise.all([
      this.prisma.accountSnapshot.findMany({ where, orderBy: { date: "asc" } }),
      this.prisma.account.findMany({
        where: { familyId: DEFAULT_FAMILY_ID, OR: [{ deletedAt: null }, { convertedAssets: { some: {} } }] }
      })
    ]);
    const accountById = new Map(accounts.map((a) => [a.id, a]));
    return snapshots
      .map((s): AccountSnapshotRecord | null => {
        const account = accountById.get(s.accountId);
        if (!account) return null;
        return {
          id: s.id,
          accountId: s.accountId,
          accountName: account.name,
          ownerName: account.ownerName,
          date: formatDate(s.date),
          value: decimalToMoney(s.value)
        };
      })
      .filter((r): r is AccountSnapshotRecord => r !== null);
  }

  async deleteSnapshot(id: string): Promise<void> {
    await this.ensureBaseData();
    await this.prisma.accountSnapshot.delete({ where: { id } });
  }

  async deleteAccount(id: string): Promise<void> {
    await this.ensureBaseData();
    await this.prisma.account.update({ where: { id }, data: { deletedAt: new Date() } });
  }

  private async assertEditableTransaction(id: string) {
    const row = await this.prisma.financeTransaction.findFirstOrThrow({
      where: { id, familyId: DEFAULT_FAMILY_ID, deletedAt: null },
      select: { sourceRecordKey: true }
    });
    if (row.sourceRecordKey?.startsWith("mortgage:")) throw new ConflictException("请在房贷公积金中更正还款");
  }

  async updateTransaction(id: string, input: CreateTransactionInput): Promise<FinanceTransaction> {
    await this.ensureBaseData();
    await this.assertEditableTransaction(id);
    const category = await this.prisma.category.findFirst({
      where: { familyId: DEFAULT_FAMILY_ID, name: input.categoryName, kind: input.kind }
    });
    const transaction = await this.prisma.financeTransaction.update({
      where: { id },
      data: {
        accountId: input.accountId ?? null,
        categoryId: category?.id ?? null,
        date: parseDate(input.date),
        kind: input.kind,
        categoryName: input.categoryName,
        memberName: input.memberName,
        amount: normalizeMoney(input.amount),
        note: input.note ?? null,
        confirmedAt: new Date()
      }
    });
    return mapTransaction(transaction);
  }

  async deleteTransaction(id: string): Promise<void> {
    await this.ensureBaseData();
    await this.assertEditableTransaction(id);
    await this.prisma.financeTransaction.update({ where: { id }, data: { deletedAt: new Date() } });
  }

  async confirmTransaction(id: string): Promise<FinanceTransaction> {
    await this.ensureBaseData();
    await this.assertEditableTransaction(id);
    const transaction = await this.prisma.financeTransaction.update({
      where: { id },
      data: { confirmedAt: new Date() }
    });
    return mapTransaction(transaction);
  }

  async importTransactions(input: ImportTransactionsInput): Promise<ImportTransactionsResult> {
    await this.ensureBaseData();
    return importBill(this.prisma, input);
  }

  async updateBudget(id: string, input: CreateBudgetInput): Promise<Budget> {
    await this.ensureBaseData();
    const category = await this.prisma.category.findFirst({
      where: { familyId: DEFAULT_FAMILY_ID, name: input.categoryName, kind: "expense" }
    });
    const budget = await this.prisma.budget.update({
      where: { id },
      data: {
        categoryId: category?.id ?? null,
        month: input.month,
        categoryName: input.categoryName,
        limitAmount: normalizeMoney(input.limitAmount)
      }
    });
    return mapBudget(budget);
  }

  async deleteBudget(id: string): Promise<void> {
    await this.ensureBaseData();
    await this.prisma.budget.delete({ where: { id } });
  }

  async updateHolding(id: string, input: CreateInvestmentHoldingInput, month?: string): Promise<InvestmentHolding> {
    await this.ensureBaseData();
    const correctHistoricalSnapshot = Boolean(month && !isCurrentMonth(month));
    const marketValue = normalizeMoney(input.marketValue);
    const investedAmount = normalizeMoney(input.investedAmount ?? investmentCost(input));
    const profit = normalizeMoney(input.profit);
    const holding = await this.prisma.$transaction(async (tx) => {
      const previous = await tx.investmentHolding.findUniqueOrThrow({
        where: { id },
        select: { accountId: true }
      });
      const updated = await tx.investmentHolding.update({
        where: { id },
        data: {
          accountId: correctHistoricalSnapshot ? previous.accountId : input.accountId,
          name: input.name,
          code: input.code?.trim() ?? "",
          type: input.type,
          ...(correctHistoricalSnapshot ? {} : { marketValue, investedAmount, profit }),
          note: input.note ?? null
        }
      });
      if (correctHistoricalSnapshot && month) {
        await tx.investmentSnapshot.upsert({
          where: { holdingId_month: { holdingId: id, month } },
          create: { familyId: DEFAULT_FAMILY_ID, holdingId: id, month, marketValue, investedAmount },
          update: { marketValue, investedAmount, confirmedAt: new Date() }
        });
        const recordedAsset = await syncHistoricalInvestmentAccountValue(tx, previous.accountId, month);
        const assetsConfirmedAt = recordedAsset ? new Date() : undefined;
        await tx.monthlyReview.upsert({
          where: { familyId_month: { familyId: DEFAULT_FAMILY_ID, month } },
          create: {
            familyId: DEFAULT_FAMILY_ID,
            month,
            investmentsConfirmedAt: new Date(),
            assetsConfirmedAt
          },
          update: { investmentsConfirmedAt: new Date(), assetsConfirmedAt }
        });
      }
      if (!correctHistoricalSnapshot) {
        await syncInvestmentAccountValue(tx, previous.accountId);
        if (input.accountId !== previous.accountId) {
          await syncInvestmentAccountValue(tx, input.accountId);
        }
      }
      return updated;
    });
    return mapHolding(holding);
  }

  async updateHoldingProfile(id: string, input: InvestmentHoldingProfileInput): Promise<InvestmentHolding> {
    await this.ensureBaseData();
    const holding = await this.prisma.$transaction(async (tx) => {
      const previous = await tx.investmentHolding.findUniqueOrThrow({
        where: { id },
        select: { accountId: true }
      });
      const updated = await tx.investmentHolding.update({
        where: { id },
        data: {
          accountId: input.accountId,
          name: input.name,
          code: input.code?.trim() ?? "",
          type: input.type,
          note: input.note ?? null
        }
      });
      await syncInvestmentAccountValue(tx, previous.accountId);
      if (input.accountId !== previous.accountId) {
        await syncInvestmentAccountValue(tx, input.accountId);
      }
      return updated;
    });
    return mapHolding(holding);
  }

  async updateHoldingValuation(
    id: string,
    input: InvestmentValuationInput,
    month?: string
  ): Promise<InvestmentHolding> {
    await this.ensureBaseData();
    const correctHistoricalSnapshot = Boolean(month && !isCurrentMonth(month));
    const marketValue = normalizeMoney(input.marketValue);
    const investedAmount = normalizeMoney(investmentCost(input));
    const profit = normalizeMoney(input.profit);
    return this.prisma.$transaction(async (tx) => {
      const previous = await tx.investmentHolding.findUniqueOrThrow({ where: { id } });
      if (!correctHistoricalSnapshot) {
        const updated = await tx.investmentHolding.update({
          where: { id },
          data: { marketValue, investedAmount, profit }
        });
        await syncInvestmentAccountValue(tx, previous.accountId);
        return mapHolding(updated);
      }
      await tx.investmentSnapshot.upsert({
        where: { holdingId_month: { holdingId: id, month: month! } },
        create: { familyId: DEFAULT_FAMILY_ID, holdingId: id, month: month!, marketValue, investedAmount },
        update: { marketValue, investedAmount, confirmedAt: new Date() }
      });
      const recordedAsset = await syncHistoricalInvestmentAccountValue(tx, previous.accountId, month!);
      const assetsConfirmedAt = recordedAsset ? new Date() : undefined;
      await tx.monthlyReview.upsert({
        where: { familyId_month: { familyId: DEFAULT_FAMILY_ID, month: month! } },
        create: {
          familyId: DEFAULT_FAMILY_ID,
          month: month!,
          investmentsConfirmedAt: new Date(),
          assetsConfirmedAt
        },
        update: { investmentsConfirmedAt: new Date(), assetsConfirmedAt }
      });
      return {
        ...mapHolding(previous),
        marketValue,
        investedAmount,
        profit,
        snapshotStatus: "available"
      };
    });
  }

  async deleteHolding(id: string): Promise<void> {
    await this.ensureBaseData();
    await this.prisma.$transaction(async (tx) => {
      const holding = await tx.investmentHolding.findUniqueOrThrow({
        where: { id },
        select: { accountId: true }
      });
      await tx.investmentHolding.update({ where: { id }, data: { deletedAt: new Date() } });
      await syncInvestmentAccountValue(tx, holding.accountId);
    });
  }

  async snapshotAllInvestments(
    month: string,
    redemptions: InvestmentRedemptionInput[] = []
  ): Promise<{ month: string; count: number }> {
    await this.ensureBaseData();
    const previous = previousMonth(month);
    const [holdings, previousSnapshots] = await Promise.all([
      this.prisma.investmentHolding.findMany({
        where: {
          familyId: DEFAULT_FAMILY_ID,
          deletedAt: null,
          createdAt: { lt: businessMonthEnd(month) }
        }
      }),
      this.prisma.investmentSnapshot.findMany({
        where: { familyId: DEFAULT_FAMILY_ID, month: previous }
      })
    ]);
    const holdingIds = new Set(holdings.map((holding) => holding.id));
    const unknownRedemption = redemptions.find((redemption) => !holdingIds.has(redemption.holdingId));
    if (unknownRedemption) {
      throw new BadRequestException("赎回记录对应的投资持仓不存在");
    }
    const redemptionByHolding = new Map(redemptions.map((redemption) => [redemption.holdingId, redemption]));
    const previousCostByHolding = new Map(
      previousSnapshots.map((snapshot) => [snapshot.holdingId, moneyToCents(decimalToMoney(snapshot.investedAmount))])
    );
    const hasPreviousPortfolioSnapshot = previousSnapshots.length > 0;
    await this.prisma.$transaction(async (tx) => {
      for (const holding of holdings) {
        const investedAmount = holding.investedAmount ?? holding.marketValue.minus(holding.profit);
        const investedCents = moneyToCents(decimalToMoney(investedAmount));
        const redemption = redemptionByHolding.get(holding.id);
        const redemptionAmountCents = redemption ? moneyToCents(normalizeMoney(redemption.redemptionAmount)) : 0;
        const previousCostCents =
          previousCostByHolding.get(holding.id) ?? (hasPreviousPortfolioSnapshot ? 0 : investedCents);
        if (redemption && !hasPreviousPortfolioSnapshot) {
          throw new BadRequestException(`${holding.name}缺少上月投资快照，无法精确计算本次赎回收益`);
        }
        const contributionCents = redemption
          ? moneyToCents(normalizeMoney(redemption.contributionAmount))
          : investedCents - previousCostCents;
        if (contributionCents < 0) {
          throw new BadRequestException(
            `${holding.name}的持仓成本下降了 ${centsToMoney(-contributionCents)}，请填写本月赎回到账金额`
          );
        }
        const redemptionCostCents = redemption ? previousCostCents + contributionCents - investedCents : 0;
        if (redemptionCostCents < 0) {
          throw new BadRequestException(`${holding.name}的本月申购总额过小，请核对支付宝本月申购汇总和当前投入成本`);
        }
        const realizedProfitCents = redemptionAmountCents - redemptionCostCents;
        await tx.investmentSnapshot.upsert({
          where: { holdingId_month: { holdingId: holding.id, month } },
          create: {
            familyId: DEFAULT_FAMILY_ID,
            holdingId: holding.id,
            month,
            investedAmount,
            marketValue: holding.marketValue,
            contributionAmount: centsToMoney(contributionCents),
            redemptionAmount: centsToMoney(redemptionAmountCents),
            redemptionCost: centsToMoney(redemptionCostCents),
            realizedProfit: centsToMoney(realizedProfitCents)
          },
          update: {
            investedAmount,
            marketValue: holding.marketValue,
            contributionAmount: centsToMoney(contributionCents),
            redemptionAmount: centsToMoney(redemptionAmountCents),
            redemptionCost: centsToMoney(redemptionCostCents),
            realizedProfit: centsToMoney(realizedProfitCents),
            confirmedAt: new Date()
          }
        });
      }
      await tx.monthlyReview.upsert({
        where: { familyId_month: { familyId: DEFAULT_FAMILY_ID, month } },
        create: { familyId: DEFAULT_FAMILY_ID, month, investmentsConfirmedAt: new Date() },
        update: { investmentsConfirmedAt: new Date() }
      });
    });
    return { month, count: holdings.length };
  }

  async updateLiability(id: string, input: CreateLiabilityInput, month?: string): Promise<Liability> {
    await this.ensureBaseData();
    return this.debts.updateLiability(id, input, month);
  }

  async repayLiability(id: string, input: RepayLiabilityInput, month?: string): Promise<Liability> {
    await this.ensureBaseData();
    return this.debts.repayLiability(id, input, month);
  }

  async listLiabilityRepayments(liabilityId: string): Promise<LiabilityRepaymentRecord[]> {
    await this.ensureBaseData();
    return this.debts.listLiabilityRepayments(liabilityId);
  }

  async deleteLiabilityRepayment(id: string): Promise<void> {
    await this.ensureBaseData();
    return this.debts.deleteLiabilityRepayment(id);
  }

  async deleteLiability(id: string): Promise<void> {
    await this.ensureBaseData();
    return this.debts.deleteLiability(id);
  }

  async snapshotAllLiabilities(month: string): Promise<{ month: string; count: number }> {
    await this.ensureBaseData();
    return this.debts.snapshotAllLiabilities(month);
  }

  async getMonthlyReview(month: string): Promise<MonthlyReviewStatus> {
    await this.ensureBaseData();
    const review = await this.prisma.monthlyReview.findUnique({
      where: { familyId_month: { familyId: DEFAULT_FAMILY_ID, month } }
    });
    const assets = review?.assetsConfirmedAt ? (await this.getMonthlyAssets(month)).total !== null : false;
    return {
      month,
      revision: review?.revision ?? 0,
      spending: Boolean(review?.spendingConfirmedAt),
      assets,
      liabilities: Boolean(review?.liabilitiesConfirmedAt),
      investments: Boolean(review?.investmentsConfirmedAt),
      income: Boolean(review?.incomeConfirmedAt),
      review: Boolean(review?.reviewCompletedAt)
    };
  }

  async getMonthlySnapshot(month: string) {
    await this.ensureBaseData();
    return this.prisma.$transaction((tx) => new SnapshotReports(tx).getMonthlySnapshot(month), {
      isolationLevel: "RepeatableRead"
    });
  }

  async listAnnualSnapshotSummaries(year: string, months?: string[]) {
    await this.ensureBaseData();
    return this.prisma.$transaction((tx) => new SnapshotReports(tx).listAnnualSnapshotSummaries(year, months), {
      isolationLevel: "RepeatableRead"
    });
  }

  async confirmMonthlySpending(month: string): Promise<MonthlyReviewStatus> {
    await this.ensureBaseData();
    await this.prisma.monthlyReview.upsert({
      where: { familyId_month: { familyId: DEFAULT_FAMILY_ID, month } },
      create: { familyId: DEFAULT_FAMILY_ID, month, spendingConfirmedAt: new Date() },
      update: { spendingConfirmedAt: new Date() }
    });
    return this.getMonthlyReview(month);
  }

  private async createBaseData(): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.family.upsert({
        where: { id: DEFAULT_FAMILY_ID },
        update: { name: DEFAULT_FAMILY_NAME },
        create: { id: DEFAULT_FAMILY_ID, name: DEFAULT_FAMILY_NAME }
      });

      // Only seed defaults into an empty family. Once a family has members /
      // categories, the user owns them — adds, renames and deletes must persist
      // across restarts and never be resurrected by re-seeding.
      const memberCount = await tx.familyMember.count({ where: { familyId: DEFAULT_FAMILY_ID } });
      if (memberCount === 0) {
        await tx.familyMember.createMany({
          data: defaultMembers.map((member) => ({
            id: member.id,
            familyId: DEFAULT_FAMILY_ID,
            name: member.name,
            role: "MEMBER"
          }))
        });
      }

      const accountTypeCount = await tx.accountTypeOption.count({ where: { familyId: DEFAULT_FAMILY_ID } });
      if (accountTypeCount === 0) {
        await tx.accountTypeOption.createMany({
          data: defaultAccountTypes.map((accountType) => ({
            id: accountType.id,
            familyId: DEFAULT_FAMILY_ID,
            name: accountType.name,
            isDefault: true,
            isActive: true
          }))
        });
      }
      const accounts = await tx.account.findMany({
        where: { familyId: DEFAULT_FAMILY_ID, deletedAt: null },
        select: { type: true }
      });
      for (const type of [...new Set(accounts.map((account) => normalizeLegacyAccountType(account.type)))]) {
        await tx.accountTypeOption.upsert({
          where: { familyId_name: { familyId: DEFAULT_FAMILY_ID, name: type } },
          create: { familyId: DEFAULT_FAMILY_ID, name: type, isDefault: false, isActive: true },
          update: {}
        });
      }

      const categoryCount = await tx.category.count({ where: { familyId: DEFAULT_FAMILY_ID } });
      if (categoryCount === 0) {
        await tx.category.createMany({
          data: defaultCategories.map((category) => ({
            id: category.id,
            familyId: DEFAULT_FAMILY_ID,
            name: category.name,
            kind: category.kind,
            note: category.note,
            expenseNature: "expenseNature" in category ? category.expenseNature : null,
            isDefault: true,
            isActive: true
          }))
        });
      }
      for (const category of expenseCategoryDefinitions) {
        await tx.category.updateMany({
          where: {
            familyId: DEFAULT_FAMILY_ID,
            name: category.name,
            kind: "expense",
            expenseNature: null
          },
          data: { expenseNature: category.expenseNature }
        });
      }

      const mappingCount = await tx.categoryMapping.count({ where: { familyId: DEFAULT_FAMILY_ID } });
      if (mappingCount === 0) {
        const categories = await tx.category.findMany({
          where: { familyId: DEFAULT_FAMILY_ID, isActive: true },
          select: { id: true, name: true, kind: true }
        });
        const targetByKey = new Map(categories.map((category) => [`${category.kind}:${category.name}`, category.id]));
        await tx.categoryMapping.createMany({
          data: defaultCategoryMappings.flatMap((mapping) => {
            const targetCategoryId = targetByKey.get(`${mapping.kind}:${mapping.targetCategoryName}`);
            return targetCategoryId
              ? [
                  {
                    familyId: DEFAULT_FAMILY_ID,
                    source: mapping.source,
                    kind: mapping.kind,
                    sourceCategory: mapping.sourceCategory,
                    targetCategoryId
                  }
                ]
              : [];
          })
        });
      }
    });
  }
}

function mapAccount(account: DbAccount): Account {
  return {
    id: account.id,
    name: account.name,
    type: account.type,
    purpose: account.purpose ?? inferAssetPurpose(account.type),
    ownerName: account.ownerName,
    currentValue: decimalToMoney(account.currentValue),
    balanceAsOf: account.balanceRecordedAt ? new Intl.DateTimeFormat("sv-SE", {timeZone:"Asia/Shanghai"}).format(account.balanceRecordedAt) : undefined,
    balanceRecordedAt: account.balanceRecordedAt?.toISOString(),
    ...(account.cumulativeProfit == null ? {} : { cumulativeProfit: decimalToMoney(account.cumulativeProfit) }),
    cashBalance: optionalDecimalToMoney(account.cashBalance),
    note: account.note ?? undefined,
    createdAt: account.createdAt.toISOString(),
    updatedAt: account.updatedAt.toISOString()
  };
}

function inferAssetPurpose(type: string): NonNullable<Account["purpose"]> {
  const normalizedType = normalizeLegacyAccountType(type);
  return ["基金", "股票", "证券", "券商理财", "理财"].some((keyword) => normalizedType.includes(keyword))
    ? "investment"
    : "daily";
}

function mapTransaction(
  transaction: DbTransaction & { member?: { name: string } | null; category?: { name: string } | null }
): FinanceTransaction {
  return {
    id: transaction.id,
    date: formatDate(transaction.date),
    kind: transaction.kind,
    categoryName: transaction.category?.name ?? transaction.categoryName,
    accountId: transaction.accountId ?? undefined,
    memberName: transaction.member?.name ?? transaction.memberName,
    amount: decimalToMoney(transaction.amount),
    note: transaction.note ?? undefined,
    source: transaction.source ?? undefined,
    sourceCategory: transaction.sourceCategory ?? undefined,
    confirmedAt: transaction.confirmedAt?.toISOString()
  };
}

function mapBudget(budget: DbBudget): Budget {
  return {
    id: budget.id,
    month: budget.month,
    categoryName: budget.categoryName,
    limitAmount: decimalToMoney(budget.limitAmount)
  };
}

function mapHolding(holding: DbHolding): InvestmentHolding {
  const marketValue = decimalToMoney(holding.marketValue);
  const investedAmount =
    holding.investedAmount === null
      ? centsToMoney(moneyToCents(marketValue) - moneyToCents(decimalToMoney(holding.profit)))
      : decimalToMoney(holding.investedAmount);
  return {
    id: holding.id,
    name: holding.name,
    code: holding.code,
    type: holding.type,
    accountId: holding.accountId,
    marketValue,
    investedAmount,
    profit: decimalToMoney(holding.profit),
    note: holding.note ?? undefined,
    createdAt: holding.createdAt.toISOString(),
    updatedAt: holding.updatedAt.toISOString()
  };
}

function mapCategory(category: DbCategory): Category {
  return {
    id: category.id,
    name: category.name,
    kind: category.kind,
    note: category.note ?? undefined,
    expenseNature: category.expenseNature ?? undefined,
    isDefault: category.isDefault,
    isActive: category.isActive
  };
}

function mapCategoryMapping(mapping: DbCategoryMapping & { targetCategory: { name: string } }): CategoryMapping {
  return {
    id: mapping.id,
    source: mapping.source as CategoryMapping["source"],
    kind: mapping.kind as CategoryMapping["kind"],
    sourceCategory: mapping.sourceCategory,
    targetCategoryId: mapping.targetCategoryId,
    targetCategoryName: mapping.targetCategory.name
  };
}

function mapAccountType(accountType: DbAccountTypeOption): AccountTypeOption {
  return {
    id: accountType.id,
    name: accountType.name,
    isDefault: accountType.isDefault,
    isActive: accountType.isActive
  };
}

function mapMember(member: FamilyMember): FamilyMemberInfo {
  return {
    id: member.id,
    name: member.name,
    icon: member.icon ?? undefined,
    userId: member.userId ?? undefined,
    role: member.role,
    archivedAt: member.archivedAt?.toISOString()
  };
}

function sortByDefaultMemberOrder(members: FamilyMember[]): FamilyMember[] {
  const rank = new Map<string, number>(defaultMembers.map((member, index) => [member.name, index]));
  return [...members].sort((left, right) => (rank.get(left.name) ?? 99) - (rank.get(right.name) ?? 99));
}

function sortByDefaultCategoryOrder(categories: DbCategory[]): DbCategory[] {
  const rank = new Map<string, number>(defaultCategories.map((category, index) => [category.name, index]));
  return [...categories].sort((left, right) => (rank.get(left.name) ?? 99) - (rank.get(right.name) ?? 99));
}

function sortByDefaultAccountTypeOrder<T extends { name: string }>(accountTypes: T[]): T[] {
  const rank = new Map<string, number>(defaultAccountTypes.map((accountType, index) => [accountType.name, index]));
  return [...accountTypes].sort((left, right) => {
    const rankDiff = (rank.get(left.name) ?? 99) - (rank.get(right.name) ?? 99);
    return rankDiff === 0 ? left.name.localeCompare(right.name, "zh-CN") : rankDiff;
  });
}

function normalizeAccountTypeName(name: string): string {
  return normalizeLegacyAccountType(name.trim());
}

function normalizeLegacyAccountType(type: string): string {
  return (
    {
      bankCard: "银行卡",
      cash: "现金",
      alipay: "支付宝",
      wechat: "微信",
      fund: "基金",
      stock: "股票",
      other: "其他"
    }[type] ?? type
  );
}

async function syncInvestmentAccountValue(tx: Prisma.TransactionClient, accountId: string): Promise<void> {
  const [aggregate, account] = await Promise.all([
    tx.investmentHolding.aggregate({
      where: { familyId: DEFAULT_FAMILY_ID, accountId, deletedAt: null },
      _sum: { marketValue: true }
    }),
    tx.account.findUniqueOrThrow({ where: { id: accountId }, select: { cashBalance: true } })
  ]);
  await tx.account.update({
    where: { id: accountId },
    data: {
      currentValue: centsToMoney(
        moneyToCents(normalizeMoney(aggregate._sum.marketValue?.toString() ?? "0")) +
          moneyToCents(decimalToMoney(account.cashBalance))
      )
    }
  });
}

async function syncHistoricalInvestmentAccountValue(
  tx: Prisma.TransactionClient,
  accountId: string,
  month: string
): Promise<boolean> {
  const date = monthSnapshotDate(month);
  const existingSnapshot = await tx.accountSnapshot.findUnique({
    where: { accountId_date: { accountId, date } },
    select: { id: true }
  });
  if (existingSnapshot) return false;
  const holdings = await tx.investmentHolding.findMany({
    where: {
      familyId: DEFAULT_FAMILY_ID,
      accountId,
      deletedAt: null,
      createdAt: { lt: businessMonthEnd(month) }
    },
    select: { id: true }
  });
  const snapshots = await tx.investmentSnapshot.findMany({
    where: {
      familyId: DEFAULT_FAMILY_ID,
      month,
      holdingId: { in: holdings.map((holding) => holding.id) }
    },
    select: { holdingId: true, marketValue: true }
  });
  if (snapshots.length !== holdings.length || !snapshots.length) return false;
  const value = sumMoney(snapshots.map((snapshot) => decimalToMoney(snapshot.marketValue)));
  await tx.accountSnapshot.upsert({
    where: { accountId_date: { accountId, date } },
    create: {
      familyId: DEFAULT_FAMILY_ID,
      accountId,
      date,
      value,
      cashBalance: "0.00"
    },
    update: {}
  });
  return true;
}
