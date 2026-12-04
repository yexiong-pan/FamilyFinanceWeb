import { BadRequestException, ConflictException, Inject, Injectable } from "@nestjs/common";
import type { Prisma, Account as DbAccount, AccountTypeOption as DbAccountTypeOption, Budget as DbBudget, Category as DbCategory, CategoryMapping as DbCategoryMapping, FamilyMember, FinanceTransaction as DbTransaction, InvestmentHolding as DbHolding, Liability as DbLiability, LiabilityRepayment as DbLiabilityRepayment } from "@prisma/client";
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
  MonthlySnapshotData,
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
import { buildImportRecordKey, buildLegacyImportKey } from "./import-deduplication";
import type { YearlySnapshotInput } from "./yearly-report";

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

  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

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
      where: { familyId: DEFAULT_FAMILY_ID },
      orderBy: { createdAt: "asc" }
    });
    return sortByDefaultMemberOrder(members).map((member) => member.name);
  }

  async listFamilyMembers(): Promise<FamilyMemberInfo[]> {
    await this.ensureBaseData();
    const members = await this.prisma.familyMember.findMany({
      where: { familyId: DEFAULT_FAMILY_ID },
      orderBy: { createdAt: "asc" }
    });
    return sortByDefaultMemberOrder(members).map(mapMember);
  }

  async createMember(input: MemberInput): Promise<FamilyMemberInfo> {
    await this.ensureBaseData();
    const member = await this.prisma.familyMember.create({
      data: { familyId: DEFAULT_FAMILY_ID, name: input.name, icon: input.icon ?? null, role: "OWNER" }
    });
    return mapMember(member);
  }

  async updateMember(id: string, input: MemberInput): Promise<FamilyMemberInfo> {
    await this.ensureBaseData();
    const member = await this.prisma.familyMember.update({
      where: { id },
      data: { name: input.name, icon: input.icon ?? null }
    });
    return mapMember(member);
  }

  async deleteMember(id: string): Promise<void> {
    await this.ensureBaseData();
    await this.prisma.familyMember.delete({ where: { id } });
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
        expenseNature: input.kind === "expense" ? input.expenseNature ?? null : null,
        isDefault: false,
        isActive: true
      },
      update: {
        isActive: true,
        note: input.note,
        expenseNature: input.kind === "expense" ? input.expenseNature ?? null : null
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
          expenseNature: input.kind === "expense" ? input.expenseNature ?? null : null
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
    const monthEnd = nextMonthStart(month);
    const snapshotDate = monthSnapshotDate(month);
    const [accounts, snapshots] = await Promise.all([
      this.prisma.account.findMany({
        where: {
          familyId: DEFAULT_FAMILY_ID,
          OR: [
            { deletedAt: null, createdAt: { lt: monthEnd } },
            { legacyPortfolioId: { not: null }, snapshots: { some: { date: snapshotDate } } },
            { convertedAssets: { some: {} }, snapshots: { some: { date: snapshotDate } } }
          ]
        },
        orderBy: { createdAt: "asc" },
        include: { monthlyProfits: { where: { month }, select: { value: true } } }
      }),
      this.prisma.accountSnapshot.findMany({
        where: { familyId: DEFAULT_FAMILY_ID, date: { lt: monthEnd } },
        orderBy: { date: "asc" }
      })
    ]);
    const latestByAccount = new Map(snapshots.map((snapshot) => [snapshot.accountId, snapshot]));
    const snapshotForMonthByAccount = new Map(
      snapshots
        .filter((snapshot) => snapshot.date.getTime() === snapshotDate.getTime())
        .map((snapshot) => [snapshot.accountId, snapshot])
    );
    return accounts.map((account) => {
      const snapshot = latestByAccount.get(account.id);
      const monthlySnapshot = snapshotForMonthByAccount.get(account.id);
      const profit = account.monthlyProfits[0]?.value;
      return {
        ...mapAccount(account),
        currentValue: snapshot ? decimalToMoney(snapshot.value) : decimalToMoney(account.currentValue),
        cumulativeProfit: profit === undefined ? undefined : decimalToMoney(profit),
        cashBalance: snapshot?.cashBalance === null || snapshot?.cashBalance === undefined
          ? optionalDecimalToMoney(account.cashBalance)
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
      return await this.prisma.$transaction(async (tx) => {
        const current = await readMonthlyAssets(tx, month);
        if (current.savedAt !== savedAt) {
          throw new ConflictException("该月资产已有更新，请刷新后重新核对");
        }
        const accountIds = new Set(balances.map(({ accountId }) => accountId));
        const recordableAccounts = current.accounts.filter((account) => account.recordable !== false);
        if (recordableAccounts.length !== accountIds.size || recordableAccounts.some(({ id }) => !accountIds.has(id))) {
          throw new ConflictException("账户列表已变化，请刷新后重新核对");
        }
        const date = monthSnapshotDate(month);
        for (const { accountId, value: balance, cumulativeProfit } of balances) {
          const value = normalizeMoney(balance);
          await tx.accountSnapshot.upsert({
            where: { accountId_date: { accountId, date } },
            create: { familyId: DEFAULT_FAMILY_ID, accountId, date, value },
            update: { value }
          });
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
          update: { assetsConfirmedAt }
        });
        return readMonthlyAssets(tx, month);
      }, { isolationLevel: "Serializable" });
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
    const sourceByAsset = new Map(accounts.filter((account) => account.legacyPortfolioId)
      .map((account) => [account.id, account.legacyPortfolioId!]));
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
        if (usePortfolioTotal.has(accountId) || (liveIds.has(accountId) && !usePortfolioTotal.has(sourceByAsset.get(accountId) ?? ""))) {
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
      include: { category: { select: { name: true } } },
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
      SELECT to_char(t.date, 'YYYY-MM') AS month, t."memberName",
             COALESCE(c.name, t."categoryName") AS "categoryName", SUM(t.amount)::text AS amount
      FROM "FinanceTransaction" t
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
      ...(filter.member ? { memberName: filter.member } : {}),
      ...(filter.status === "pending" ? { confirmedAt: null } : {}),
      ...(filter.status === "confirmed" ? { confirmedAt: { not: null } } : {}),
      ...(filter.expenseNature ? { category: { expenseNature: filter.expenseNature } } : {}),
      ...(filter.min !== undefined || filter.max !== undefined ? {
        amount: {
          ...(filter.min === undefined ? {} : { gte: normalizeMoney(String(filter.min)) }),
          ...(filter.max === undefined ? {} : { lte: normalizeMoney(String(filter.max)) })
        }
      } : {})
    };
    const direction: Prisma.SortOrder = filter.sortOrder === "asc" ? "asc" : "desc";
    const orderBy: Prisma.FinanceTransactionOrderByWithRelationInput[] = filter.sortBy === "amount"
      ? [{ amount: direction }, { date: "desc" }, { createdAt: "desc" }]
      : [{ date: direction }, { createdAt: direction }];
    const [items, total, aggregate] = await Promise.all([
      this.prisma.financeTransaction.findMany({
        where,
        include: { category: { select: { name: true } } },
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
      include: { category: { select: { name: true } } },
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
        where: { familyId: DEFAULT_FAMILY_ID, deletedAt: null, createdAt: { lt: nextMonthStart(month) } },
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
    const liabilities = await this.prisma.liability.findMany({
      where: { familyId: DEFAULT_FAMILY_ID, deletedAt: null },
      orderBy: { createdAt: "asc" }
    });
    return liabilities.map(mapLiability);
  }

  async listLiabilitiesForMonth(month: string): Promise<Liability[]> {
    await this.ensureBaseData();
    if (isCurrentMonth(month)) return this.listLiabilities();
    const [liabilities, snapshots] = await Promise.all([
      this.prisma.liability.findMany({
        where: {
          familyId: DEFAULT_FAMILY_ID,
          createdAt: { lt: nextMonthStart(month) },
          OR: [{ deletedAt: null }, { deletedAt: { gte: nextMonthStart(month) } }]
        },
        orderBy: { createdAt: "asc" }
      }),
      this.prisma.liabilitySnapshot.findMany({ where: { familyId: DEFAULT_FAMILY_ID, month } })
    ]);
    const snapshotByLiability = new Map(snapshots.map((snapshot) => [snapshot.liabilityId, snapshot]));
    return liabilities.map((liability) => {
      const snapshot = snapshotByLiability.get(liability.id);
      if (!snapshot) return mapLiability(liability);
      return {
        ...mapLiability(liability),
        currentBalance: decimalToMoney(snapshot.currentBalance),
        monthlyPayment: snapshot.monthlyPayment === null ? undefined : decimalToMoney(snapshot.monthlyPayment),
        paymentDay: snapshot.paymentDay ?? undefined,
        repaymentSchedule: snapshot.repaymentSchedule,
        status: snapshot.status,
        remainingPeriods: snapshot.remainingPeriods ?? undefined
      };
    });
  }

  async createLiability(input: CreateLiabilityInput): Promise<Liability> {
    await this.ensureBaseData();
    const liability = await this.prisma.liability.create({
      data: {
        familyId: DEFAULT_FAMILY_ID,
        name: input.name,
        type: input.type,
        ownerName: input.ownerName,
        initialBalance: normalizeMoney(input.initialBalance ?? input.currentBalance),
        currentBalance: normalizeMoney(input.currentBalance),
        monthlyPayment:
          input.monthlyPayment === undefined ? null : normalizeMoney(input.monthlyPayment),
        paymentDay: input.paymentDay ?? null,
        repaymentSchedule: input.repaymentSchedule,
        remainingPeriods: input.remainingPeriods ?? null,
        lender: input.lender,
        status: input.status ?? "active",
        note: input.note
      }
    });
    return mapLiability(liability);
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
        ...(correctHistoricalSnapshot ? {} : {
          currentValue, cashBalance,
          ...(input.cumulativeProfit === undefined ? {} : {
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
      accounts.map((account) => this.snapshotAccount(
        account.id,
        decimalToMoney(account.currentValue),
        optionalDecimalToMoney(account.cashBalance),
        date
      ))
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

  async listAllSnapshots(filter?: { accountId?: string; from?: string; to?: string }): Promise<AccountSnapshotRecord[]> {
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

  // Note: by product decision, editing/deleting a transaction does NOT re-adjust
  // the account balance (only createTransaction moves balances).
  async updateTransaction(id: string, input: CreateTransactionInput): Promise<FinanceTransaction> {
    await this.ensureBaseData();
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
    await this.prisma.financeTransaction.update({ where: { id }, data: { deletedAt: new Date() } });
  }

  async confirmTransaction(id: string): Promise<FinanceTransaction> {
    await this.ensureBaseData();
    const transaction = await this.prisma.financeTransaction.update({
      where: { id },
      data: { confirmedAt: new Date() }
    });
    return mapTransaction(transaction);
  }

  // Bulk import (e.g. an Alipay bill). Missing expense/income categories are
  // created on the fly so the imported categories become reusable.
  async importTransactions(input: ImportTransactionsInput): Promise<ImportTransactionsResult> {
    await this.ensureBaseData();
    return this.prisma.$transaction(async (tx) => {
      const importLockKey = `finance-import:${DEFAULT_FAMILY_ID}:${input.source}`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${importLockKey}))`;
      if (input.accountId) {
        await tx.account.findFirstOrThrow({
          where: { id: input.accountId, familyId: DEFAULT_FAMILY_ID, deletedAt: null }
        });
      }

      const dates = input.items.map((item) => parseDate(item.date));
      const recordKeys = input.items.map((item) => buildImportRecordKey(input.source, item));
      const existingKeyRows = recordKeys.length === 0
        ? []
        : await tx.financeTransaction.findMany({
            where: {
              familyId: DEFAULT_FAMILY_ID,
              sourceRecordKey: { in: recordKeys }
            },
            select: { sourceRecordKey: true }
          });
      const existingKeys = new Set(
        existingKeyRows
          .map((row) => row.sourceRecordKey)
          .filter((key): key is string => Boolean(key))
      );
      const legacyRows = dates.length === 0
        ? []
        : await tx.financeTransaction.findMany({
            where: {
              familyId: DEFAULT_FAMILY_ID,
              source: input.source,
              sourceRecordKey: null,
              date: {
                gte: new Date(Math.min(...dates.map((date) => date.valueOf()))),
                lt: new Date(Math.max(...dates.map((date) => date.valueOf())) + 24 * 60 * 60 * 1000)
              }
            },
            select: {
              date: true,
              kind: true,
              amount: true,
              note: true,
              sourceCategory: true
            }
          });
      const legacyCounts = new Map<string, number>();
      for (const row of legacyRows) {
        const key = buildLegacyImportKey(row);
        legacyCounts.set(key, (legacyCounts.get(key) ?? 0) + 1);
      }

      const rows: Prisma.FinanceTransactionCreateManyInput[] = [];
      const seenKeys = new Set<string>();
      let duplicates = 0;
      for (const item of input.items) {
        const sourceRecordKey = buildImportRecordKey(input.source, item);
        if (existingKeys.has(sourceRecordKey) || seenKeys.has(sourceRecordKey)) {
          duplicates += 1;
          continue;
        }
        seenKeys.add(sourceRecordKey);

        const legacyKey = buildLegacyImportKey(item);
        const legacyCount = legacyCounts.get(legacyKey) ?? 0;
        if (legacyCount > 0) {
          legacyCounts.set(legacyKey, legacyCount - 1);
          duplicates += 1;
          continue;
        }

        let categoryId: string | undefined;
        let categoryName = item.categoryName;
        if (item.kind === "expense" || item.kind === "income") {
          const category = await tx.category.findFirst({
            where: {
              familyId: DEFAULT_FAMILY_ID,
              name: item.categoryName,
              kind: item.kind,
              isActive: true
            }
          });
          const fallback = category ?? await tx.category.findFirstOrThrow({
            where: {
              familyId: DEFAULT_FAMILY_ID,
              name: item.kind === "expense" ? "待分类支出" : "待分类收入",
              kind: item.kind,
              isActive: true
            }
          });
          categoryId = fallback.id;
          categoryName = fallback.name;
        }
        rows.push({
          familyId: DEFAULT_FAMILY_ID,
          accountId: input.accountId ?? null,
          categoryId,
          date: parseDate(item.date),
          kind: item.kind,
          categoryName,
          memberName: input.memberName,
          amount: normalizeMoney(item.amount),
          note: item.note,
          source: input.source,
          sourceCategory: item.sourceCategory ?? item.categoryName,
          sourceRecordKey,
          confirmedAt: null
        });
      }

      const created = rows.length === 0
        ? { count: 0 }
        : await tx.financeTransaction.createMany({ data: rows });
      return {
        imported: created.count,
        duplicates
      };
    });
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
          createdAt: { lt: nextMonthStart(month) }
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
        const previousCostCents = previousCostByHolding.get(holding.id)
          ?? (hasPreviousPortfolioSnapshot ? 0 : investedCents);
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
        const redemptionCostCents = redemption
          ? previousCostCents + contributionCents - investedCents
          : 0;
        if (redemptionCostCents < 0) {
          throw new BadRequestException(
            `${holding.name}的本月申购总额过小，请核对支付宝本月申购汇总和当前投入成本`
          );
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
    if (month && !isCurrentMonth(month)) {
      return this.prisma.$transaction(async (tx) => {
        const liability = await tx.liability.findFirstOrThrow({
          where: { id, familyId: DEFAULT_FAMILY_ID, deletedAt: null }
        });
        const snapshot = await tx.liabilitySnapshot.upsert({
          where: { liabilityId_month: { liabilityId: id, month } },
          create: {
            familyId: DEFAULT_FAMILY_ID,
            liabilityId: id,
            month,
            currentBalance: normalizeMoney(input.currentBalance),
            monthlyPayment: input.monthlyPayment === undefined ? null : normalizeMoney(input.monthlyPayment),
            paymentDay: input.paymentDay ?? null,
            repaymentSchedule: input.repaymentSchedule,
            remainingPeriods: input.remainingPeriods ?? null,
            status: input.status ?? "active"
          },
          update: {
            currentBalance: normalizeMoney(input.currentBalance),
            monthlyPayment: input.monthlyPayment === undefined ? null : normalizeMoney(input.monthlyPayment),
            paymentDay: input.paymentDay ?? null,
            repaymentSchedule: input.repaymentSchedule,
            remainingPeriods: input.remainingPeriods ?? null,
            status: input.status ?? "active",
            confirmedAt: new Date()
          }
        });
        await markLiabilitiesReviewed(tx, month);
        return mapLiabilitySnapshot(liability, snapshot);
      });
    }
    const liability = await this.prisma.liability.update({
      where: { id },
      data: {
        name: input.name,
        type: input.type,
        ownerName: input.ownerName,
        ...(input.initialBalance === undefined ? {} : { initialBalance: normalizeMoney(input.initialBalance) }),
        currentBalance: normalizeMoney(input.currentBalance),
        monthlyPayment:
          input.monthlyPayment === undefined ? null : normalizeMoney(input.monthlyPayment),
        paymentDay: input.paymentDay ?? null,
        repaymentSchedule: input.repaymentSchedule,
        remainingPeriods: input.remainingPeriods ?? null,
        lender: input.lender ?? null,
        status: input.status ?? "active",
        note: input.note ?? null
      }
    });
    return mapLiability(liability);
  }

  // A repayment reduces the outstanding balance (clamped at 0) and, when set,
  // decrements the remaining periods. Reaching zero balance/periods settles it.
  async repayLiability(id: string, input: RepayLiabilityInput, month?: string): Promise<Liability> {
    await this.ensureBaseData();
    const repaymentMonth = month ?? input.date.slice(0, 7);
    const amount = normalizeMoney(input.amount);
    const amountCents = moneyToCents(amount);
    const historical = !isCurrentMonth(repaymentMonth);
    const updated = await this.prisma.$transaction(async (tx) => {
      const liability = await tx.liability.findFirstOrThrow({
        where: { id, familyId: DEFAULT_FAMILY_ID, deletedAt: null }
      });
      const existingSnapshot = historical
        ? await tx.liabilitySnapshot.findUnique({ where: { liabilityId_month: { liabilityId: id, month: repaymentMonth } } })
        : null;
      const source = existingSnapshot ?? liability;
      const sourceBalance = moneyToCents(decimalToMoney(source.currentBalance));
      if (amountCents > sourceBalance) throw new BadRequestException("还款金额不能大于当前余额");
      const balanceCents = sourceBalance - amountCents;
      const remaining =
        source.remainingPeriods === null ? null : Math.max(0, source.remainingPeriods - 1);
      const settled = balanceCents === 0 || remaining === 0;
      const status = settled ? "paidOff" : source.status;
      const snapshot = await tx.liabilitySnapshot.upsert({
        where: { liabilityId_month: { liabilityId: id, month: repaymentMonth } },
        create: {
          familyId: DEFAULT_FAMILY_ID,
          liabilityId: id,
          month: repaymentMonth,
          currentBalance: centsToMoney(balanceCents),
          monthlyPayment: source.monthlyPayment,
          paymentDay: source.paymentDay,
          repaymentSchedule: source.repaymentSchedule,
          remainingPeriods: remaining,
          status
        },
        update: {
          currentBalance: centsToMoney(balanceCents),
          monthlyPayment: source.monthlyPayment,
          paymentDay: source.paymentDay,
          repaymentSchedule: source.repaymentSchedule,
          remainingPeriods: remaining,
          status,
          confirmedAt: new Date()
        }
      });
      await tx.liabilityRepayment.create({
        data: {
          familyId: DEFAULT_FAMILY_ID,
          liabilityId: id,
          date: parseDate(input.date),
          amount,
          note: input.note?.trim() || null,
          appliedToLive: !historical
        }
      });
      if (historical) await markLiabilitiesReviewed(tx, repaymentMonth);
      if (!historical) {
        const live = await tx.liability.update({
          where: { id },
          data: { currentBalance: centsToMoney(balanceCents), remainingPeriods: remaining, status }
        });
        return mapLiability(live);
      }
      return mapLiabilitySnapshot(liability, snapshot);
    });
    return updated;
  }

  async listLiabilityRepayments(liabilityId: string): Promise<LiabilityRepaymentRecord[]> {
    await this.ensureBaseData();
    const repayments = await this.prisma.liabilityRepayment.findMany({
      where: { liabilityId, familyId: DEFAULT_FAMILY_ID },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }]
    });
    return repayments.map(mapLiabilityRepayment);
  }

  async deleteLiabilityRepayment(id: string): Promise<void> {
    await this.ensureBaseData();
    await this.prisma.$transaction(async (tx) => {
      const repayment = await tx.liabilityRepayment.findFirstOrThrow({
        where: { id, familyId: DEFAULT_FAMILY_ID },
        include: { liability: true }
      });
      const month = formatDate(repayment.date).slice(0, 7);
      const amountCents = moneyToCents(decimalToMoney(repayment.amount));
      if (repayment.appliedToLive) {
        const liability = repayment.liability;
        const currentBalance = centsToMoney(moneyToCents(decimalToMoney(liability.currentBalance)) + amountCents);
        const remainingPeriods = liability.remainingPeriods === null ? null : liability.remainingPeriods + 1;
        await tx.liability.update({
          where: { id: liability.id },
          data: {
            currentBalance,
            remainingPeriods,
            status: liability.status === "paidOff" ? "active" : liability.status
          }
        });
      }
      const snapshot = await tx.liabilitySnapshot.findUniqueOrThrow({
        where: { liabilityId_month: { liabilityId: repayment.liabilityId, month } }
      });
      const currentBalance = centsToMoney(moneyToCents(decimalToMoney(snapshot.currentBalance)) + amountCents);
      const remainingPeriods = snapshot.remainingPeriods === null ? null : snapshot.remainingPeriods + 1;
      await tx.liabilitySnapshot.update({
        where: { id: snapshot.id },
        data: {
          currentBalance,
          remainingPeriods,
          status: snapshot.status === "paidOff" ? "active" : snapshot.status,
          confirmedAt: new Date()
        }
      });
      await tx.liabilityRepayment.delete({ where: { id } });
    });
  }

  async deleteLiability(id: string): Promise<void> {
    await this.ensureBaseData();
    await this.prisma.liability.update({ where: { id }, data: { deletedAt: new Date() } });
  }


  async snapshotAllLiabilities(month: string): Promise<{ month: string; count: number }> {
    await this.ensureBaseData();
    const liabilities = await this.prisma.liability.findMany({
      where: {
        familyId: DEFAULT_FAMILY_ID,
        deletedAt: null,
        createdAt: { lt: nextMonthStart(month) }
      }
    });
    await this.prisma.$transaction(async (tx) => {
      for (const liability of liabilities) {
        await tx.liabilitySnapshot.upsert({
          where: { liabilityId_month: { liabilityId: liability.id, month } },
          create: {
            familyId: DEFAULT_FAMILY_ID,
            liabilityId: liability.id,
            month,
            currentBalance: liability.currentBalance,
            monthlyPayment: liability.monthlyPayment,
            paymentDay: liability.paymentDay,
            repaymentSchedule: liability.repaymentSchedule,
            status: liability.status,
            remainingPeriods: liability.remainingPeriods
          },
          update: {
            confirmedAt: new Date()
          }
        });
      }
      await tx.monthlyReview.upsert({
        where: { familyId_month: { familyId: DEFAULT_FAMILY_ID, month } },
        create: { familyId: DEFAULT_FAMILY_ID, month, liabilitiesConfirmedAt: new Date() },
        update: { liabilitiesConfirmedAt: new Date() }
      });
    });
    return { month, count: liabilities.length };
  }

  async getMonthlyReview(month: string): Promise<MonthlyReviewStatus> {
    await this.ensureBaseData();
    const review = await this.prisma.monthlyReview.findUnique({
      where: { familyId_month: { familyId: DEFAULT_FAMILY_ID, month } }
    });
    const assets = review?.assetsConfirmedAt ? (await this.getMonthlyAssets(month)).total !== null : false;
    return {
      month,
      spending: Boolean(review?.spendingConfirmedAt),
      assets,
      liabilities: Boolean(review?.liabilitiesConfirmedAt),
      investments: Boolean(review?.investmentsConfirmedAt),
      income: Boolean(review?.incomeConfirmedAt),
      review: Boolean(review?.reviewCompletedAt)
    };
  }

  async getMonthlySnapshot(month: string): Promise<MonthlySnapshotData> {
    await this.ensureBaseData();
    const previous = previousMonth(month);
    const currentDate = monthSnapshotDate(month);
    const previousDate = monthSnapshotDate(previous);
    const [
      assets,
      previousAssets,
      liabilities,
      previousLiabilities,
      investments,
      previousInvestments,
      investmentHistory,
      review
    ] = await Promise.all([
      this.prisma.accountSnapshot.findMany({
        where: { familyId: DEFAULT_FAMILY_ID, date: currentDate },
        include: { account: { select: { name: true, type: true, ownerName: true } } }
      }),
      this.prisma.accountSnapshot.findMany({
        where: { familyId: DEFAULT_FAMILY_ID, date: previousDate },
        include: { account: { select: { name: true, type: true, ownerName: true } } }
      }),
      this.prisma.liabilitySnapshot.findMany({
        where: { familyId: DEFAULT_FAMILY_ID, month },
        include: { liability: { select: { name: true, ownerName: true } } }
      }),
      this.prisma.liabilitySnapshot.findMany({
        where: { familyId: DEFAULT_FAMILY_ID, month: previous },
        include: { liability: { select: { name: true, ownerName: true } } }
      }),
      this.prisma.investmentSnapshot.findMany({
        where: { familyId: DEFAULT_FAMILY_ID, month },
        include: {
          holding: {
            select: { name: true, code: true, account: { select: { name: true } } }
          }
        }
      }),
      this.prisma.investmentSnapshot.findMany({
        where: { familyId: DEFAULT_FAMILY_ID, month: previous },
        include: {
          holding: {
            select: { name: true, code: true, account: { select: { name: true } } }
          }
        }
      }),
      this.prisma.investmentSnapshot.findMany({
        where: { familyId: DEFAULT_FAMILY_ID, month: { lte: month } },
        orderBy: { month: "asc" }
      }),
      this.prisma.monthlyReview.findUnique({
        where: { familyId_month: { familyId: DEFAULT_FAMILY_ID, month } }
      })
    ]);

    const previousAssetById = new Map(previousAssets.map((item) => [item.accountId, decimalToMoney(item.value)]));
    const previousLiabilityById = new Map(
      previousLiabilities.map((item) => [item.liabilityId, decimalToMoney(item.currentBalance)])
    );
    const previousInvestmentById = new Map(previousInvestments.map((item) => {
      const investedAmount = decimalToMoney(item.investedAmount);
      const marketValue = decimalToMoney(item.marketValue);
      return [item.holdingId, {
        investedAmount,
        marketValue,
        profit: subtractMoney(marketValue, investedAmount)
      }];
    }));
    const hasPreviousInvestmentPeriod = previousInvestments.length > 0;

    const assetItems = assets.map((item) => {
      const value = decimalToMoney(item.value);
      const previousValue = previousAssetById.get(item.accountId);
      return {
        accountId: item.accountId,
        accountName: item.account.name,
        accountType: item.account.type,
        ownerName: item.account.ownerName,
        value,
        ...(previousValue === undefined ? {} : { change: subtractMoney(value, previousValue) })
      };
    });
    const liabilityItems = liabilities.map((item) => {
      const currentBalance = decimalToMoney(item.currentBalance);
      const previousValue = previousLiabilityById.get(item.liabilityId);
      return {
        liabilityId: item.liabilityId,
        liabilityName: item.liability.name,
        ownerName: item.liability.ownerName,
        currentBalance,
        ...(item.monthlyPayment === null ? {} : { monthlyPayment: decimalToMoney(item.monthlyPayment) }),
        ...(item.remainingPeriods === null ? {} : { remainingPeriods: item.remainingPeriods }),
        ...(previousValue === undefined ? {} : { change: subtractMoney(currentBalance, previousValue) })
      };
    });
    const investmentItems = investments.map((item) => {
      const investedAmount = decimalToMoney(item.investedAmount);
      const marketValue = decimalToMoney(item.marketValue);
      const profit = subtractMoney(marketValue, investedAmount);
      const investedCents = moneyToCents(investedAmount);
      const previousItem = previousInvestmentById.get(item.holdingId);
      const contributionAmount = decimalToMoney(item.contributionAmount ?? 0);
      const redemptionAmount = decimalToMoney(item.redemptionAmount ?? 0);
      const redemptionCost = decimalToMoney(item.redemptionCost ?? 0);
      const realizedProfit = decimalToMoney(item.realizedProfit ?? 0);
      const previousProfit = previousItem?.profit ?? "0.00";
      const periodProfit = addMoney(subtractMoney(profit, previousProfit), realizedProfit);
      const periodDenominatorCents = moneyToCents(previousItem?.marketValue ?? "0")
        + Math.round(moneyToCents(contributionAmount) / 2)
        - Math.round(moneyToCents(redemptionAmount) / 2);
      return {
        holdingId: item.holdingId,
        holdingName: item.holding.name,
        code: item.holding.code,
        accountName: item.holding.account.name,
        investedAmount,
        marketValue,
        profit,
        returnRate: investedCents === 0 ? 0 : Math.round((moneyToCents(profit) / investedCents) * 10000) / 100,
        contributionAmount,
        redemptionAmount,
        redemptionCost,
        realizedProfit,
        ...(hasPreviousInvestmentPeriod ? {
          periodProfit,
          ...(periodDenominatorCents <= 0 ? {} : {
            periodReturnRate: Math.round((moneyToCents(periodProfit) / periodDenominatorCents) * 10000) / 100
          })
        } : {}),
        ...(previousItem === undefined ? {} : { change: subtractMoney(marketValue, previousItem.marketValue) })
      };
    });

    const totalAssets = sumMoney(assetItems.map((item) => item.value));
    const totalLiabilities = sumMoney(liabilityItems.map((item) => item.currentBalance));
    const investmentMarketValue = sumMoney(investmentItems.map((item) => item.marketValue));
    const investmentInvested = sumMoney(investmentItems.map((item) => item.investedAmount));
    const investmentContribution = sumMoney(investmentItems.map((item) => item.contributionAmount));
    const investmentRedemption = sumMoney(investmentItems.map((item) => item.redemptionAmount));
    const investmentRealizedProfit = sumMoney(investmentItems.map((item) => item.realizedProfit));
    const previousInvestmentMarketValue = sumMoney(previousInvestments.map((item) => decimalToMoney(item.marketValue)));
    const previousInvestmentInvested = sumMoney(previousInvestments.map((item) => decimalToMoney(item.investedAmount)));
    const currentUnrealizedProfit = subtractMoney(investmentMarketValue, investmentInvested);
    const previousUnrealizedProfit = subtractMoney(previousInvestmentMarketValue, previousInvestmentInvested);
    const investmentPeriodProfit = addMoney(
      subtractMoney(currentUnrealizedProfit, previousUnrealizedProfit),
      investmentRealizedProfit
    );
    const investmentPeriodDenominatorCents = moneyToCents(previousInvestmentMarketValue)
      + Math.round(moneyToCents(investmentContribution) / 2)
      - Math.round(moneyToCents(investmentRedemption) / 2);
    const cumulativeRealizedProfit = sumMoney(
      investmentHistory.map((item) => decimalToMoney(item.realizedProfit ?? 0))
    );
    const cumulativeRedemptionCost = sumMoney(
      investmentHistory.map((item) => decimalToMoney(item.redemptionCost ?? 0))
    );
    const investmentCumulativeProfit = addMoney(currentUnrealizedProfit, cumulativeRealizedProfit);
    const investmentCumulativeCostCents = moneyToCents(investmentInvested) + moneyToCents(cumulativeRedemptionCost);
    const investmentMonths = summarizeInvestmentMonths(investmentHistory);
    const investmentMonthByKey = new Map(investmentMonths.map((item) => [item.month, item]));
    const yearMonths = investmentMonths.filter((item) => item.month.startsWith(`${month.slice(0, 4)}-`) && item.month <= month);
    let investmentYearProfitCents = 0;
    let investmentYearGrowth = 1;
    let hasInvestmentYearRate = false;
    for (const item of yearMonths) {
      const previousItem = investmentMonthByKey.get(previousMonth(item.month));
      if (!previousItem) continue;
      const periodProfitCents = item.unrealizedProfitCents - previousItem.unrealizedProfitCents + item.realizedProfitCents;
      investmentYearProfitCents += periodProfitCents;
      const denominatorCents = previousItem.marketValueCents
        + Math.round(item.contributionCents / 2)
        - Math.round(item.redemptionCents / 2);
      if (denominatorCents > 0) {
        investmentYearGrowth *= 1 + periodProfitCents / denominatorCents;
        hasInvestmentYearRate = true;
      }
    }
    const netAssets = subtractMoney(totalAssets, totalLiabilities);
    const previousNetAssets = subtractMoney(
      sumMoney(previousAssets.map((item) => decimalToMoney(item.value))),
      sumMoney(previousLiabilities.map((item) => decimalToMoney(item.currentBalance)))
    );
    const hasPrevious = previousAssets.length > 0 || previousLiabilities.length > 0 || previousInvestments.length > 0;

    return {
      month,
      review: {
        month,
        spending: Boolean(review?.spendingConfirmedAt),
        income: Boolean(review?.incomeConfirmedAt),
        assets: Boolean(review?.assetsConfirmedAt),
        liabilities: Boolean(review?.liabilitiesConfirmedAt),
        investments: Boolean(review?.investmentsConfirmedAt),
        review: Boolean(review?.reviewCompletedAt)
      },
      summary: {
        totalAssets,
        totalLiabilities,
        netAssets,
        investmentMarketValue,
        investmentProfit: currentUnrealizedProfit,
        investmentContribution,
        investmentRedemption,
        ...(hasPreviousInvestmentPeriod ? {
          investmentPeriodProfit,
          ...(investmentPeriodDenominatorCents <= 0 ? {} : {
            investmentPeriodReturnRate: Math.round((moneyToCents(investmentPeriodProfit) / investmentPeriodDenominatorCents) * 10000) / 100
          })
        } : {}),
        investmentYearProfit: centsToMoney(investmentYearProfitCents),
        ...(hasInvestmentYearRate ? {
          investmentYearReturnRate: Math.round((investmentYearGrowth - 1) * 10000) / 100
        } : {}),
        investmentCumulativeProfit,
        investmentCumulativeReturnRate: investmentCumulativeCostCents === 0
          ? 0
          : Math.round((moneyToCents(investmentCumulativeProfit) / investmentCumulativeCostCents) * 10000) / 100,
        ...(hasPrevious ? { netAssetsChange: subtractMoney(netAssets, previousNetAssets) } : {})
      },
      assets: assetItems,
      liabilities: liabilityItems,
      investments: investmentItems
    };
  }

  async listAnnualSnapshotSummaries(year: string): Promise<YearlySnapshotInput[]> {
    await this.ensureBaseData();
    const previousDecember = `${Number(year) - 1}-12`;
    const lastMonth = `${year}-12`;
    const firstDate = monthSnapshotDate(previousDecember);
    const lastDate = monthSnapshotDate(lastMonth);
    const [assetSnapshots, liabilitySnapshots, investmentSnapshots, accountProfits, reviews] = await Promise.all([
      this.prisma.accountSnapshot.findMany({
        where: { familyId: DEFAULT_FAMILY_ID, date: { gte: firstDate, lte: lastDate } }
      }),
      this.prisma.liabilitySnapshot.findMany({
        where: { familyId: DEFAULT_FAMILY_ID, month: { gte: previousDecember, lte: lastMonth } }
      }),
      this.prisma.investmentSnapshot.findMany({
        where: { familyId: DEFAULT_FAMILY_ID, month: { gte: previousDecember, lte: lastMonth } }
      }),
      this.prisma.accountMonthlyProfit.findMany({
        where: { account: { familyId: DEFAULT_FAMILY_ID }, month: { gte: previousDecember, lte: lastMonth } }
      }),
      this.prisma.monthlyReview.findMany({
        where: { familyId: DEFAULT_FAMILY_ID, month: { gte: previousDecember, lte: lastMonth } }
      })
    ]);
    const reviewsByMonth = new Map(reviews.map((review) => [review.month, review]));
    const months = [previousDecember, ...Array.from({ length: 12 }, (_, index) => `${year}-${String(index + 1).padStart(2, "0")}`)];

    return months.map((month) => {
      const review = reviewsByMonth.get(month);
      const monthAssets = assetSnapshots.filter((snapshot) => formatDate(snapshot.date) === formatDate(monthSnapshotDate(month)));
      const monthLiabilities = liabilitySnapshots.filter((snapshot) => snapshot.month === month);
      const monthInvestments = investmentSnapshots.filter((snapshot) => snapshot.month === month);
      const monthProfits = accountProfits.filter((snapshot) => snapshot.month === month);
      const assetsAvailable = Boolean(review?.assetsConfirmedAt) || (month === previousDecember && monthAssets.length > 0);
      const liabilitiesAvailable = Boolean(review?.liabilitiesConfirmedAt) || (month === previousDecember && monthLiabilities.length > 0);
      const investmentsAvailable = Boolean(review?.investmentsConfirmedAt) || (month === previousDecember && monthInvestments.length > 0);
      const totalAssets = sumMoney(monthAssets.map((snapshot) => decimalToMoney(snapshot.value)));
      const totalLiabilities = sumMoney(monthLiabilities.map((snapshot) => decimalToMoney(snapshot.currentBalance)));
      const investmentMarketValue = sumMoney(monthInvestments.map((snapshot) => decimalToMoney(snapshot.marketValue)));
      const investmentInvested = sumMoney(monthInvestments.map((snapshot) => decimalToMoney(snapshot.investedAmount)));

      return {
        month,
        ...(month === previousDecember ? {} : {
          review: {
            month,
            spending: Boolean(review?.spendingConfirmedAt),
            income: Boolean(review?.incomeConfirmedAt),
            assets: Boolean(review?.assetsConfirmedAt),
            liabilities: Boolean(review?.liabilitiesConfirmedAt),
            investments: Boolean(review?.investmentsConfirmedAt),
            review: Boolean(review?.reviewCompletedAt)
          }
        }),
        ...(assetsAvailable ? { totalAssets } : {}),
        ...(liabilitiesAvailable ? { totalLiabilities } : {}),
        ...(assetsAvailable && liabilitiesAvailable ? { netAssets: subtractMoney(totalAssets, totalLiabilities) } : {}),
        ...(monthProfits.length ? { assetCumulativeProfit: sumMoney(monthProfits.map(({ value }) => decimalToMoney(value))) } : {}),
        ...(investmentsAvailable ? {
          investmentMarketValue,
          investmentProfit: subtractMoney(investmentMarketValue, investmentInvested)
        } : {})
      };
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
            role: "OWNER"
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
              ? [{
                  familyId: DEFAULT_FAMILY_ID,
                  source: mapping.source,
                  kind: mapping.kind,
                  sourceCategory: mapping.sourceCategory,
                  targetCategoryId
                }]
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
  transaction: DbTransaction & { category?: { name: string } | null }
): FinanceTransaction {
  return {
    id: transaction.id,
    date: formatDate(transaction.date),
    kind: transaction.kind,
    categoryName: transaction.category?.name ?? transaction.categoryName,
    accountId: transaction.accountId ?? undefined,
    memberName: transaction.memberName,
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
  const investedAmount = holding.investedAmount === null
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

function mapLiability(liability: DbLiability): Liability {
  return {
    id: liability.id,
    name: liability.name,
    type: liability.type,
    ownerName: liability.ownerName,
    initialBalance:
      liability.initialBalance === null ? undefined : decimalToMoney(liability.initialBalance),
    currentBalance: decimalToMoney(liability.currentBalance),
    monthlyPayment:
      liability.monthlyPayment === null ? undefined : decimalToMoney(liability.monthlyPayment),
    paymentDay: liability.paymentDay ?? undefined,
    repaymentSchedule: liability.repaymentSchedule,
    remainingPeriods: liability.remainingPeriods ?? undefined,
    lender: liability.lender ?? undefined,
    status: liability.status,
    note: liability.note ?? undefined,
    createdAt: liability.createdAt.toISOString(),
    updatedAt: liability.updatedAt.toISOString()
  };
}

function mapLiabilitySnapshot(
  liability: DbLiability,
  snapshot: {
    currentBalance: Prisma.Decimal;
    monthlyPayment: Prisma.Decimal | null;
    paymentDay: number | null;
    repaymentSchedule: DbLiability["repaymentSchedule"];
    remainingPeriods: number | null;
    status: DbLiability["status"];
  }
): Liability {
  return {
    ...mapLiability(liability),
    currentBalance: decimalToMoney(snapshot.currentBalance),
    monthlyPayment: snapshot.monthlyPayment === null ? undefined : decimalToMoney(snapshot.monthlyPayment),
    paymentDay: snapshot.paymentDay ?? undefined,
    repaymentSchedule: snapshot.repaymentSchedule,
    remainingPeriods: snapshot.remainingPeriods ?? undefined,
    status: snapshot.status
  };
}

function mapLiabilityRepayment(repayment: DbLiabilityRepayment): LiabilityRepaymentRecord {
  return {
    id: repayment.id,
    liabilityId: repayment.liabilityId,
    date: formatDate(repayment.date),
    amount: decimalToMoney(repayment.amount),
    note: repayment.note ?? undefined,
    createdAt: repayment.createdAt.toISOString()
  };
}

async function markLiabilitiesReviewed(tx: Prisma.TransactionClient, month: string): Promise<void> {
  await tx.monthlyReview.upsert({
    where: { familyId_month: { familyId: DEFAULT_FAMILY_ID, month } },
    create: { familyId: DEFAULT_FAMILY_ID, month, liabilitiesConfirmedAt: new Date() },
    update: { liabilitiesConfirmedAt: new Date() }
  });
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

function mapCategoryMapping(
  mapping: DbCategoryMapping & { targetCategory: { name: string } }
): CategoryMapping {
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
  return { id: member.id, name: member.name, icon: member.icon ?? undefined, userId: member.userId ?? undefined };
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
  return {
    bankCard: "银行卡",
    cash: "现金",
    alipay: "支付宝",
    wechat: "微信",
    fund: "基金",
    stock: "股票",
    other: "其他"
  }[type] ?? type;
}

async function readMonthlyAssets(tx: Prisma.TransactionClient, month: string): Promise<MonthlyAssets> {
  const [result] = await readMonthlyAssetMonths(tx, [month]);
  return result!;
}

async function readMonthlyAssetMonths(tx: Prisma.TransactionClient, months: string[]): Promise<MonthlyAssets[]> {
  const periods = months.map((month) => ({
    month,
    end: new Date(`${formatDate(nextMonthStart(month))}T00:00:00+08:00`),
    date: monthSnapshotDate(month),
    previousDate: monthSnapshotDate(previousMonth(month))
  }));
  const firstEnd = periods[0]!.end;
  const lastEnd = periods.at(-1)!.end;
  const dates = periods.map(({ date }) => date);
  const [reviews, accounts] = await Promise.all([
    tx.monthlyReview.findMany({
      where: { familyId: DEFAULT_FAMILY_ID, month: { in: months } },
      select: { month: true, assetsConfirmedAt: true }
    }),
    tx.account.findMany({
      where: {
        familyId: DEFAULT_FAMILY_ID,
        OR: [
          { createdAt: { lt: lastEnd }, OR: [{ deletedAt: null }, { deletedAt: { gte: firstEnd } }] },
          { snapshots: { some: { date: { in: dates } } } },
          { monthlyProfits: { some: { month: { in: months } } } }
        ]
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: {
        id: true, name: true, ownerName: true, createdAt: true, deletedAt: true, legacyPortfolioId: true,
        _count: { select: { convertedAssets: true } },
        snapshots: { where: { date: { in: [periods[0]!.previousDate, ...dates] } }, select: { date: true, value: true } },
        monthlyProfits: { where: { month: { in: months } }, select: { month: true, value: true } }
      }
    })
  ]);
  const savedAtByMonth = new Map(reviews.map(({ month, assetsConfirmedAt }) => [month, assetsConfirmedAt]));
  const accountsWithValues = accounts.map(({ snapshots, monthlyProfits, ...account }) => ({
    ...account,
    values: new Map(snapshots.map(({ date, value }) => [date.getTime(), decimalToMoney(value)])),
    profits: new Map(monthlyProfits.map(({ month, value }) => [month, decimalToMoney(value)]))
  }));
  return periods.map(({ month, end, date, previousDate }) => {
    const savedAt = savedAtByMonth.get(month) ?? null;
    const rows = accountsWithValues.flatMap(({ id, name, ownerName, createdAt, deletedAt, legacyPortfolioId, _count, values, profits }) => {
      const value = values.get(date.getTime());
      const cumulativeProfit = profits.get(month);
      const recordable = value !== undefined || (!_count?.convertedAssets && createdAt < end && (!deletedAt || deletedAt >= end));
      if (!recordable && cumulativeProfit === undefined) return [];
      const counted = recordable && savedAt !== null && (createdAt <= savedAt || (legacyPortfolioId != null && value !== undefined));
      return [{
        counted,
        account: {
          id, name, ownerName,
          balance: !savedAt || counted ? value ?? null : null,
          previousBalance: values.get(previousDate.getTime()) ?? null,
          cumulativeProfit,
          recordable
        }
      }];
    });
    const recorded = rows.filter(({ counted }) => counted).map(({ account }) => account.balance);
    const profits = rows.flatMap(({ account }) => account.cumulativeProfit === undefined ? [] : [account.cumulativeProfit]);
    return {
      month,
      savedAt: savedAt?.toISOString() ?? null,
      total: recorded.length && recorded.every((value) => value !== null) ? sumMoney(recorded) : null,
      ...(profits.length ? { cumulativeProfit: sumMoney(profits) } : {}),
      accounts: rows.map(({ account }) => account)
    };
  });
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
        moneyToCents(normalizeMoney(aggregate._sum.marketValue?.toString() ?? "0"))
        + moneyToCents(decimalToMoney(account.cashBalance))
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
      createdAt: { lt: nextMonthStart(month) }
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

function decimalToMoney(value: Prisma.Decimal): MoneyAmount {
  return normalizeMoney(value.toString());
}

function optionalDecimalToMoney(value: { toString(): string } | null | undefined): MoneyAmount {
  return normalizeMoney(value?.toString() ?? "0");
}

function moneyToCents(value: MoneyAmount): number {
  const trimmed = value.trim();
  const sign = trimmed.startsWith("-") ? -1 : 1;
  const [integerPart = "0", fractionPart = ""] = trimmed.replace(/^[+-]/, "").split(".");
  return sign * (Number.parseInt(integerPart, 10) * 100 + Number.parseInt(`${fractionPart}00`.slice(0, 2), 10));
}

function centsToMoney(cents: number): MoneyAmount {
  const sign = cents < 0 ? "-" : "";
  const absolute = Math.abs(cents);
  return `${sign}${Math.floor(absolute / 100)}.${String(absolute % 100).padStart(2, "0")}`;
}

function sumMoney(values: MoneyAmount[]): MoneyAmount {
  return centsToMoney(values.reduce((sum, value) => sum + moneyToCents(value), 0));
}

function addMoney(left: MoneyAmount, right: MoneyAmount): MoneyAmount {
  return centsToMoney(moneyToCents(left) + moneyToCents(right));
}

function subtractMoney(left: MoneyAmount, right: MoneyAmount): MoneyAmount {
  return centsToMoney(moneyToCents(left) - moneyToCents(right));
}

function summarizeInvestmentMonths(items: Array<{
  month: string;
  marketValue: Prisma.Decimal;
  investedAmount: Prisma.Decimal;
  contributionAmount: Prisma.Decimal;
  redemptionAmount: Prisma.Decimal;
  realizedProfit: Prisma.Decimal;
}>): Array<{
  month: string;
  marketValueCents: number;
  unrealizedProfitCents: number;
  contributionCents: number;
  redemptionCents: number;
  realizedProfitCents: number;
}> {
  const byMonth = new Map<string, {
    month: string;
    marketValueCents: number;
    unrealizedProfitCents: number;
    contributionCents: number;
    redemptionCents: number;
    realizedProfitCents: number;
  }>();
  for (const item of items) {
    const summary = byMonth.get(item.month) ?? {
      month: item.month,
      marketValueCents: 0,
      unrealizedProfitCents: 0,
      contributionCents: 0,
      redemptionCents: 0,
      realizedProfitCents: 0
    };
    const marketValueCents = moneyToCents(decimalToMoney(item.marketValue));
    const investedAmountCents = moneyToCents(decimalToMoney(item.investedAmount));
    summary.marketValueCents += marketValueCents;
    summary.unrealizedProfitCents += marketValueCents - investedAmountCents;
    summary.contributionCents += moneyToCents(decimalToMoney(item.contributionAmount));
    summary.redemptionCents += moneyToCents(decimalToMoney(item.redemptionAmount));
    summary.realizedProfitCents += moneyToCents(decimalToMoney(item.realizedProfit));
    byMonth.set(item.month, summary);
  }
  return [...byMonth.values()].sort((left, right) => left.month.localeCompare(right.month));
}

function monthDateWhere(month: string): { date: { gte: Date; lt: Date } } {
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

function nextMonthStart(month: string): Date {
  return monthDateWhere(month).date.lt;
}

function currentFinanceMonth(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit"
  }).formatToParts(now);
  const year = parts.find((part) => part.type === "year")?.value;
  const monthNumber = parts.find((part) => part.type === "month")?.value;
  return `${year}-${monthNumber}`;
}

function isCurrentMonth(month: string, now = new Date()): boolean {
  return month === currentFinanceMonth(now);
}

function monthSnapshotDate(month: string): Date {
  const next = nextMonthStart(month);
  return new Date(next.getTime() - 24 * 60 * 60 * 1000);
}

function previousMonth(month: string): string {
  const { gte } = monthDateWhere(month).date;
  const date = new Date(Date.UTC(gte.getUTCFullYear(), gte.getUTCMonth() - 1, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function investmentCost(input: Pick<CreateInvestmentHoldingInput, "marketValue" | "profit">): MoneyAmount {
  return centsToMoney(moneyToCents(input.marketValue) - moneyToCents(input.profit));
}

function parseDate(date: string): Date {
  return new Date(`${date}T00:00:00.000Z`);
}

function formatDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function startOfTodayUtc(): Date {
  return new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`);
}
