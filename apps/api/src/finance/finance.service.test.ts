import { describe, expect, it, vi } from "vitest";
import type {
  Account,
  AccountTypeOption,
  Budget,
  FinanceTransaction,
  InvestmentHolding,
  Liability
} from "@family-finance/shared";
import { FinanceService } from "./finance.service";
import {
  FINANCE_REPOSITORY,
  type FinanceRepository
} from "./finance.repository";
import type {
  AccountTypeInput,
  Category,
  CategoryInput,
  CreateAccountInput,
  UpdateAccountInput,
  CreateBudgetInput,
  CreateInvestmentHoldingInput,
  CreateLiabilityInput,
  CreateTransactionInput,
  ImportTransactionsInput,
  MemberInput
} from "./finance.types";

describe("FinanceService", () => {
  it("returns an empty real ledger instead of seeded demo finance data", async () => {
    const service = new FinanceService(createRepository());

    const summary = await service.getDashboardSummary("2026-06");

    expect(FINANCE_REPOSITORY).toBe(Symbol.for("family-finance.repository"));
    expect(summary.totalAssets).toBe("0.00");
    expect(summary.monthlyIncome).toBe("0.00");
    expect(summary.monthlyExpense).toBe("0.00");
    expect(summary.monthlyBalance).toBe("0.00");
    expect(summary.categoryBreakdown).toEqual([]);
    expect(summary.budgetUsages).toEqual([]);
  });

  it("persists user-created accounts and transactions through the repository", async () => {
    const repository = createRepository();
    const service = new FinanceService(repository);

    const account = await service.createAccount({
      name: "真实招商银行卡",
      type: "bankCard",
      ownerName: "家庭共同",
      currentValue: "1000",
      note: "用户自己录入"
    });
    const transaction = await service.createTransaction({
      date: "2026-06-18",
      kind: "expense",
      categoryName: "餐饮",
      accountId: account.id,
      memberName: "家庭共同",
      amount: "120.00",
      note: "真实支出"
    });

    expect(transaction.id).toMatch(/^transaction-/);
    expect(await service.listTransactions({ month: "2026-06" })).toContainEqual(transaction);
    // Transactions do not adjust account balances; the account stays as entered.
    expect((await service.listAccounts())[0]?.currentValue).toBe("1000.00");
    expect(await service.getDashboardSummary("2026-06")).toMatchObject({
      totalAssets: "1000.00",
      monthlyExpense: "120.00",
      monthlyIncome: "0.00",
      monthlyBalance: "-120.00"
    });
  });

  it("updates account amount through the normal edit flow", async () => {
    const service = new FinanceService(createRepository());
    const account = await service.createAccount({
      name: "招商银行卡",
      type: "bankCard",
      ownerName: "家庭共同",
      currentValue: "1000",
      note: "初始录入"
    });

    const updated = await service.updateAccount(account.id, {
      name: "招商银行卡",
      type: "bankCard",
      ownerName: "家庭共同",
      currentValue: "1500",
      note: "编辑余额"
    });

    expect(updated.currentValue).toBe("1500.00");
    expect((await service.listAccounts())[0]?.currentValue).toBe("1500.00");
  });

  it("preserves custom account types", async () => {
    const service = new FinanceService(createRepository());

    const account = await service.createAccount({
      name: "券商理财账户",
      type: "券商理财",
      ownerName: "家庭共同",
      currentValue: "12000",
      note: "自定义类型"
    });

    expect(account.type).toBe("券商理财");
    expect((await service.listAccounts())[0]?.type).toBe("券商理财");
  });

  it("manages account type options for settings", async () => {
    const service = new FinanceService(createRepository());

    expect((await service.listAccountTypes()).map((type) => type.name)).toEqual([
      "银行卡",
      "现金",
      "支付宝",
      "微信",
      "基金",
      "股票",
      "其他"
    ]);

    const created = await service.createAccountType({ name: "券商理财" });
    expect(created).toMatchObject({ name: "券商理财", isDefault: false, isActive: true });

    const updated = await service.updateAccountType(created.id, { name: "券商账户" });
    expect(updated.name).toBe("券商账户");

    await service.deleteAccountType(created.id);
    expect((await service.listAccountTypes()).map((type) => type.name)).not.toContain("券商账户");
  });

  it("lists all snapshots and deletes one through the service", async () => {
    const service = new FinanceService(createRepository());
    const all = await service.listAllSnapshots({ accountId: "a1" });
    expect(all).toEqual([]);
    await expect(service.deleteSnapshot("s1")).resolves.toBeUndefined();
  });

  it("keeps only default configuration, not fake finance records", async () => {
    const service = new FinanceService(createRepository());

    expect(await service.listMembers()).toEqual(["丈夫", "妻子", "家庭共同"]);
    expect((await service.listCategories()).map((category) => category.name)).toEqual([
      "房贷",
      "餐饮",
      "交通",
      "育儿",
      "购物",
      "工资",
      "投资收益"
    ]);
    expect(await service.listAccounts()).toEqual([]);
    expect(await service.listBudgets("2026-06")).toEqual([]);
    expect(await service.listHoldings()).toEqual([]);
  });

  it("builds a historical monthly report from month-scoped financial snapshots", async () => {
    const repository = createRepository();
    const account = {
      id: "account-june",
      name: "六月余额",
      type: "银行卡",
      ownerName: "家庭共同",
      currentValue: "8800.00"
    };
    const listAccountsForMonth = vi.fn(async () => [account]);
    const listLiabilitiesForMonth = vi.fn(async () => []);
    const listHoldingsForMonth = vi.fn(async () => []);
    Object.assign(repository, { listAccountsForMonth, listLiabilitiesForMonth, listHoldingsForMonth });

    const summary = await new FinanceService(repository).getDashboardSummary("2026-06");

    expect(summary.totalAssets).toBe("8800.00");
    expect(listAccountsForMonth).toHaveBeenCalledWith("2026-06");
    expect(listLiabilitiesForMonth).toHaveBeenCalledWith("2026-06");
    expect(listHoldingsForMonth).toHaveBeenCalledWith("2026-06");
  });

  it("uses mortgage cash payments instead of counting provident-fund offsets as bank debt", async () => {
    const repository = createRepository();
    Object.assign(repository, {
      listLiabilitiesForMonth: vi.fn(async () => [
        { id: "mortgage-liability", name: "住房组合贷款", type: "mortgage", ownerName: "雄哥", currentBalance: "2700000.00", monthlyPayment: "11676.98", paymentDay: 20, repaymentSchedule: "monthly", status: "active" },
        { id: "car-liability", name: "汽车贷款", type: "carLoan", ownerName: "雄哥", currentBalance: "30000.00", monthlyPayment: "2000.00", paymentDay: 10, repaymentSchedule: "monthly", status: "active" }
      ])
    });
    const mortgageService = {
      mortgageCashflowObligations: vi.fn(async () => [{
        liabilityId: "mortgage-liability", mortgageId: "mortgage-1", mortgageName: "住房组合贷款", dueDate: "2026-08-20", status: "scheduled" as const,
        totalAmount: "11676.98", providentFundOffset: "9500.00", selfFundAmount: "2176.98"
      }])
    };

    const summary = await new FinanceService(repository, mortgageService).getDashboardSummary("2026-08");

    expect(summary).toMatchObject({
      monthlyDebtPayment: "13676.98",
      monthlyProvidentFundOffset: "9500.00",
      monthlyDebtCashPayment: "4176.98"
    });
    expect(summary.mortgageCashflows).toHaveLength(1);
  });

  it("confirms liability and investment snapshots for the selected month", async () => {
    const repository = createRepository();
    const snapshotAllLiabilities = vi.fn(async () => ({ month: "2026-07", count: 2 }));
    const snapshotAllInvestments = vi.fn(async () => ({ month: "2026-07", count: 3 }));
    Object.assign(repository, { snapshotAllLiabilities, snapshotAllInvestments });
    const service = new FinanceService(repository);

    await expect((service as any).snapshotAllLiabilities("2026-07")).resolves.toEqual({ month: "2026-07", count: 2 });
    await expect((service as any).snapshotAllInvestments("2026-07")).resolves.toEqual({ month: "2026-07", count: 3 });
    expect(snapshotAllLiabilities).toHaveBeenCalledWith("2026-07");
    expect(snapshotAllInvestments).toHaveBeenCalledWith("2026-07", []);
  });

  it("requires a non-negative monthly contribution total for each redemption", async () => {
    const repository = createRepository();
    const snapshotAllInvestments = vi.fn(async () => ({ month: "2026-07", count: 1 }));
    Object.assign(repository, { snapshotAllInvestments });
    const service = new FinanceService(repository);

    await expect(service.snapshotAllInvestments("2026-07", [{
      holdingId: "holding-1",
      redemptionAmount: "5000.00",
      contributionAmount: "1000.00"
    }])).resolves.toEqual({ month: "2026-07", count: 1 });
    await expect(service.snapshotAllInvestments("2026-07", [{
      holdingId: "holding-1",
      redemptionAmount: "5000.00",
      contributionAmount: "-1.00"
    }])).rejects.toThrow("本月申购总额必须大于或等于 0");
  });

  it("validates valuation updates independently from holding profile updates", async () => {
    const repository = createRepository();
    const holding = {
      id: "holding-1",
      name: "纳斯达克100",
      code: "019172",
      type: "fund" as const,
      accountId: "account-fund",
      marketValue: "100.00",
      investedAmount: "80.00",
      profit: "20.00"
    };
    const updateHoldingProfile = vi.spyOn(repository, "updateHoldingProfile").mockResolvedValue(holding);
    const updateHoldingValuation = vi.spyOn(repository, "updateHoldingValuation").mockResolvedValue(holding);
    const service = new FinanceService(repository);

    await service.updateHoldingProfile("holding-1", {
      name: "纳斯达克100",
      code: "019172",
      type: "fund",
      accountId: "account-fund"
    });
    expect(updateHoldingProfile).toHaveBeenCalledOnce();
    await expect(service.updateHoldingValuation("holding-1", {
      marketValue: "100.00",
      profit: "120.00"
    })).rejects.toThrow("持有收益必须是有效数字且不能大于当前金额");
    expect(updateHoldingValuation).not.toHaveBeenCalled();
  });

  it("requires a valid monthly payment and payment day for fixed monthly liabilities", async () => {
    const service = new FinanceService(createRepository());
    const base = {
      name: "房贷",
      type: "mortgage" as const,
      ownerName: "雄哥",
      initialBalance: "1000000.00",
      currentBalance: "800000.00",
      repaymentSchedule: "monthly" as const
    };

    await expect(service.createLiability(base)).rejects.toThrow("必须填写大于 0 的月供");
    await expect(service.createLiability({ ...base, monthlyPayment: "6200.00", paymentDay: 8 })).resolves.toMatchObject({
      repaymentSchedule: "monthly",
      monthlyPayment: "6200.00",
      paymentDay: 8
    });
    await expect(service.createLiability({
      ...base,
      name: "私人借款",
      repaymentSchedule: "flexible"
    })).resolves.toMatchObject({ repaymentSchedule: "flexible" });
  });

  it("validates repayment dates and forwards the selected month to the repository", async () => {
    const repository = createRepository();
    const repayLiability = vi.fn(async (id: string) => ({
      id,
      name: "房贷",
      type: "mortgage" as const,
      ownerName: "雄哥",
      currentBalance: "800000.00",
      repaymentSchedule: "monthly" as const,
      status: "active" as const
    }));
    Object.assign(repository, { repayLiability });
    const service = new FinanceService(repository);

    await expect(service.repayLiability("liability-1", {
      amount: "100.00",
      date: "2026-07-15",
      note: "提前还款"
    }, "2026-07")).resolves.toMatchObject({ id: "liability-1" });
    expect(repayLiability).toHaveBeenCalledWith("liability-1", expect.objectContaining({ date: "2026-07-15" }), "2026-07");
    await expect(service.repayLiability("liability-1", {
      amount: "100.00",
      date: "2026-07-32"
    }, "2026-07")).rejects.toThrow("还款日期格式必须为 YYYY-MM-DD");
  });
});

function createRepository(): FinanceRepository {
  const familyMembers: { id: string; name: string; icon?: string }[] = [
    { id: "member-husband", name: "丈夫" },
    { id: "member-wife", name: "妻子" },
    { id: "member-family", name: "家庭共同" }
  ];
  const categories: Category[] = [
    { id: "category-mortgage", name: "房贷", kind: "expense", isDefault: true, isActive: true },
    { id: "category-food", name: "餐饮", kind: "expense", isDefault: true, isActive: true },
    { id: "category-transport", name: "交通", kind: "expense", isDefault: true, isActive: true },
    { id: "category-child", name: "育儿", kind: "expense", isDefault: true, isActive: true },
    { id: "category-shopping", name: "购物", kind: "expense", isDefault: true, isActive: true },
    { id: "category-salary", name: "工资", kind: "income", isDefault: true, isActive: true },
    { id: "category-investment", name: "投资收益", kind: "income", isDefault: true, isActive: true }
  ];
  const accountTypes: AccountTypeOption[] = [
    { id: "account-type-bank-card", name: "银行卡", isDefault: true, isActive: true },
    { id: "account-type-cash", name: "现金", isDefault: true, isActive: true },
    { id: "account-type-alipay", name: "支付宝", isDefault: true, isActive: true },
    { id: "account-type-wechat", name: "微信", isDefault: true, isActive: true },
    { id: "account-type-fund", name: "基金", isDefault: true, isActive: true },
    { id: "account-type-stock", name: "股票", isDefault: true, isActive: true },
    { id: "account-type-other", name: "其他", isDefault: true, isActive: true }
  ];
  const accounts: Account[] = [];
  const transactions: FinanceTransaction[] = [];
  const budgets: Budget[] = [];
  const holdings: InvestmentHolding[] = [];
  const liabilities: Liability[] = [];

  return {
    async ensureBaseData() {
      return undefined;
    },
    async listMembers() {
      return familyMembers.map((member) => member.name);
    },
    async listFamilyMembers() {
      return familyMembers;
    },
    async createMember(input: MemberInput) {
      const member = { id: `member-${familyMembers.length + 1}`, name: input.name, icon: input.icon };
      familyMembers.push(member);
      return member;
    },
    async updateMember(id: string, input: MemberInput) {
      const member = familyMembers.find((item) => item.id === id);
      if (!member) throw new Error("not found");
      member.name = input.name;
      member.icon = input.icon;
      return member;
    },
    async restoreMember() {},
    async deleteMember(id: string) {
      const index = familyMembers.findIndex((item) => item.id === id);
      if (index >= 0) familyMembers.splice(index, 1);
    },
    async listAccountTypes() {
      return accountTypes.filter((item) => item.isActive);
    },
    async createAccountType(input: AccountTypeInput) {
      const existing = accountTypes.find((item) => item.name === input.name);
      if (existing) {
        existing.isActive = true;
        return existing;
      }
      const accountType: AccountTypeOption = {
        id: `account-type-${accountTypes.length + 1}`,
        name: input.name,
        isDefault: false,
        isActive: true
      };
      accountTypes.push(accountType);
      return accountType;
    },
    async updateAccountType(id: string, input: AccountTypeInput) {
      const accountType = accountTypes.find((item) => item.id === id);
      if (!accountType) throw new Error("not found");
      accountType.name = input.name;
      return accountType;
    },
    async deleteAccountType(id: string) {
      const accountType = accountTypes.find((item) => item.id === id);
      if (accountType) accountType.isActive = false;
    },
    async listCategories() {
      return categories.filter((item) => item.isActive);
    },
    async createCategory(input: CategoryInput) {
      const existing = categories.find((item) => item.name === input.name && item.kind === input.kind);
      if (existing) {
        existing.isActive = true;
        return existing;
      }
      const category: Category = {
        id: `category-${categories.length + 1}`,
        name: input.name,
        kind: input.kind,
        isDefault: false,
        isActive: true
      };
      categories.push(category);
      return category;
    },
    async updateCategory(id: string, input: CategoryInput) {
      const category = categories.find((item) => item.id === id);
      if (!category) throw new Error("not found");
      category.name = input.name;
      category.kind = input.kind;
      return category;
    },
    async deleteCategory(id: string) {
      const category = categories.find((item) => item.id === id);
      if (category) category.isActive = false;
    },
    async listCategoryMappings() {
      return [];
    },
    async createCategoryMapping(input) {
      return { id: "mapping-1", targetCategoryName: "餐饮", ...input };
    },
    async updateCategoryMapping(id, input) {
      return { id, targetCategoryName: "餐饮", ...input };
    },
    async deleteCategoryMapping() {
      return undefined;
    },
    async listAccounts() {
      return accounts;
    },
    async listAccountsForMonth() {
      return accounts;
    },
    async getMonthlyAssets(month) {
      return { month, savedAt: null, total: null, accounts: [] };
    },
    async getMonthlyAssetHistory() {
      return [];
    },
    async saveMonthlyAssets(input) {
      return { month: input.month, savedAt: null, total: null, accounts: [] };
    },
    async createAccount(input: CreateAccountInput) {
      const account = { id: `account-${accounts.length + 1}`, ...input, currentValue: normalizeMoney(input.currentValue) };
      accounts.push(account);
      return account;
    },
    async updateAccount(id: string, input: UpdateAccountInput) {
      const index = accounts.findIndex((item) => item.id === id);
      if (index < 0) throw new Error("Account not found");
      const existing = accounts[index]!;
      const updated = { ...existing, ...input, currentValue: normalizeMoney(input.currentValue) };
      accounts[index] = updated;
      return updated;
    },
    async snapshotAllAccounts() {
      return { date: "2026-07-01", count: accounts.length };
    },
    async listAccountSnapshots(_accountId: string) {
      return [];
    },
    async listAllSnapshots() {
      return [];
    },
    async deleteSnapshot() {
      return undefined;
    },
    async deleteAccount(id: string) {
      const index = accounts.findIndex((item) => item.id === id);
      if (index >= 0) accounts.splice(index, 1);
    },
    async listAssetTrend() {
      return [];
    },
    async listTransactions(filter = {}) {
      return filter.month ? transactions.filter((item) => item.date.slice(0, 7) === filter.month) : transactions;
    },
    async listMonthlyCategoryExpenses() { return []; },
    async listTransactionsPage(filter) {
      const items = transactions.filter((item) => item.date.slice(0, 7) === filter.month && item.kind === filter.kind);
      return {
        items: items.slice((filter.page - 1) * filter.pageSize, filter.page * filter.pageSize),
        total: items.length,
        totalAmount: items.reduce((sum, item) => sum + Number(item.amount), 0).toFixed(2)
      };
    },
    async listTransactionsForYear(year: string) {
      return transactions.filter((item) => item.date.startsWith(year));
    },
    // Transactions are an independent ledger and do not touch account balances.
    async createTransaction(input: CreateTransactionInput) {
      const transaction = { id: `transaction-${transactions.length + 1}`, ...input, amount: normalizeMoney(input.amount) };
      transactions.push(transaction);
      return transaction;
    },
    async updateTransaction(id: string, input: CreateTransactionInput) {
      const transaction = { id, ...input, amount: normalizeMoney(input.amount) };
      const index = transactions.findIndex((item) => item.id === id);
      if (index >= 0) transactions[index] = transaction;
      return transaction;
    },
    async confirmTransaction(id: string) {
      const transaction = transactions.find((item) => item.id === id);
      if (!transaction) throw new Error("not found");
      transaction.confirmedAt = new Date().toISOString();
      return transaction;
    },
    async deleteTransaction(id: string) {
      const index = transactions.findIndex((item) => item.id === id);
      if (index >= 0) transactions.splice(index, 1);
    },
    async importTransactions(input: ImportTransactionsInput) {
      for (const item of input.items) {
        transactions.push({
          id: `transaction-${transactions.length + 1}`,
          date: item.date,
          kind: item.kind,
          categoryName: item.categoryName,
          accountId: input.accountId,
          memberName: input.memberName,
          amount: normalizeMoney(item.amount),
          note: item.note
        });
      }
      return { imported: input.items.length, duplicates: 0 };
    },
    async listBudgets(month?: string) {
      return month ? budgets.filter((item) => item.month === month) : budgets;
    },
    async createBudget(input: CreateBudgetInput) {
      const budget = { id: `budget-${budgets.length + 1}`, ...input, limitAmount: normalizeMoney(input.limitAmount) };
      budgets.push(budget);
      return budget;
    },
    async updateBudget(id: string, input: CreateBudgetInput) {
      const budget = { id, ...input, limitAmount: normalizeMoney(input.limitAmount) };
      const index = budgets.findIndex((item) => item.id === id);
      if (index >= 0) budgets[index] = budget;
      return budget;
    },
    async deleteBudget(id: string) {
      const index = budgets.findIndex((item) => item.id === id);
      if (index >= 0) budgets.splice(index, 1);
    },
    async listHoldings() {
      return holdings;
    },
    async listHoldingsForMonth() {
      return holdings;
    },
    async snapshotAllInvestments(month: string) {
      return { month, count: holdings.length };
    },
    async createHolding(input: CreateInvestmentHoldingInput) {
      const holding = {
        id: `holding-${holdings.length + 1}`,
        ...input,
        marketValue: normalizeMoney(input.marketValue),
        profit: normalizeMoney(input.profit)
      };
      holdings.push(holding);
      return holding;
    },
    async updateHolding(id: string, input: CreateInvestmentHoldingInput) {
      const holding = {
        id,
        ...input,
        marketValue: normalizeMoney(input.marketValue),
        profit: normalizeMoney(input.profit)
      };
      const index = holdings.findIndex((item) => item.id === id);
      if (index >= 0) holdings[index] = holding;
      return holding;
    },
    async updateHoldingProfile(id, input) {
      const holding = holdings.find((item) => item.id === id);
      if (!holding) throw new Error("not found");
      Object.assign(holding, input);
      return holding;
    },
    async updateHoldingValuation(id, input) {
      const holding = holdings.find((item) => item.id === id);
      if (!holding) throw new Error("not found");
      holding.marketValue = normalizeMoney(input.marketValue);
      holding.profit = normalizeMoney(input.profit);
      holding.investedAmount = subtractMoney(holding.marketValue, holding.profit);
      return holding;
    },
    async deleteHolding(id: string) {
      const index = holdings.findIndex((item) => item.id === id);
      if (index >= 0) holdings.splice(index, 1);
    },
    async listLiabilities() {
      return liabilities;
    },
    async listLiabilitiesForMonth() {
      return liabilities;
    },
    async snapshotAllLiabilities(month: string) {
      return { month, count: liabilities.length };
    },
    async getMonthlyReview(month: string) {
      return { month, spending: false, income: false, assets: false, liabilities: false, investments: false, review: false };
    },
    async getMonthlySnapshot(month: string) {
      return {
        month,
        review: { month, spending: false, income: false, assets: false, liabilities: false, investments: false, review: false },
        summary: {
          totalAssets: "0.00",
          totalLiabilities: "0.00",
          netAssets: "0.00",
          investmentMarketValue: "0.00",
          investmentProfit: "0.00",
          investmentContribution: "0.00",
          investmentRedemption: "0.00",
          investmentYearProfit: "0.00",
          investmentCumulativeProfit: "0.00",
          investmentCumulativeReturnRate: 0
        },
        assets: [],
        liabilities: [],
        investments: []
      };
    },
    async listAnnualSnapshotSummaries() {
      return [];
    },
    async confirmMonthlySpending(month: string) {
      return { month, spending: true, income: false, assets: false, liabilities: false, investments: false, review: false };
    },
    async createLiability(input: CreateLiabilityInput) {
      const liability: Liability = {
        id: `liability-${liabilities.length + 1}`,
        ...input,
        currentBalance: normalizeMoney(input.currentBalance),
        monthlyPayment:
          input.monthlyPayment === undefined ? undefined : normalizeMoney(input.monthlyPayment),
        status: input.status ?? "active"
      };
      liabilities.push(liability);
      return liability;
    },
    async updateLiability(id: string, input: CreateLiabilityInput) {
      const liability: Liability = {
        id,
        ...input,
        currentBalance: normalizeMoney(input.currentBalance),
        monthlyPayment:
          input.monthlyPayment === undefined ? undefined : normalizeMoney(input.monthlyPayment),
        status: input.status ?? "active"
      };
      const index = liabilities.findIndex((item) => item.id === id);
      if (index >= 0) liabilities[index] = liability;
      return liability;
    },
    async repayLiability(id: string, input: { amount: string }) {
      const liability = liabilities.find((item) => item.id === id);
      if (!liability) throw new Error("not found");
      const balance = Math.max(0, toCents(liability.currentBalance) - toCents(input.amount));
      const remaining =
        liability.remainingPeriods === undefined ? undefined : Math.max(0, liability.remainingPeriods - 1);
      liability.currentBalance = fromCents(balance);
      liability.remainingPeriods = remaining;
      if (balance === 0 || remaining === 0) liability.status = "paidOff";
      return liability;
    },
    async listLiabilityRepayments() {
      return [];
    },
    async deleteLiabilityRepayment() {
      return undefined;
    },
    async deleteLiability(id: string) {
      const index = liabilities.findIndex((item) => item.id === id);
      if (index >= 0) liabilities.splice(index, 1);
    }
  };
}

function addMoney(left: string, right: string): string {
  return fromCents(toCents(left) + toCents(right));
}

function subtractMoney(left: string, right: string): string {
  return fromCents(toCents(left) - toCents(right));
}

function normalizeMoney(value: string): string {
  return fromCents(toCents(value));
}

function toCents(value: string): number {
  const [integer = "0", fraction = ""] = value.replace(/,/g, "").split(".");
  return Number.parseInt(integer, 10) * 100 + Number.parseInt(`${fraction}00`.slice(0, 2), 10);
}

function fromCents(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const absolute = Math.abs(cents);
  return `${sign}${Math.floor(absolute / 100)}.${String(absolute % 100).padStart(2, "0")}`;
}
