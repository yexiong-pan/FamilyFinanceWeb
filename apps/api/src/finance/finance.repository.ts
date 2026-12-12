import type {
  Account,
  AccountSnapshotRecord,
  AccountTypeOption,
  AssetTrendPoint,
  Budget,
  FamilyMemberInfo,
  FinanceTransaction,
  ImportTransactionsResult,
  InvestmentRedemptionInput,
  InvestmentHolding,
  InvestmentHoldingProfileInput,
  InvestmentValuationInput,
  Liability,
  LiabilityRepaymentRecord,
  MonthlyCategoryExpense,
  MonthlyAssets,
  MonthlyAssetHistoryPeriod,
  MonthlyReviewStatus,
  MonthlySnapshotData,
  MoneyAmount,
  SaveMonthlyAssetsInput,
  TransactionPage,
  TransactionPageFilter
} from "@family-finance/shared";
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
import type { YearlySnapshotInput } from "./yearly-report";

export const FINANCE_REPOSITORY = Symbol.for("family-finance.repository");

export interface FinanceRepository {
  ensureBaseData(): Promise<void>;
  listMembers(): Promise<string[]>;
  listFamilyMembers(archived?: boolean): Promise<FamilyMemberInfo[]>;
  createMember(input: MemberInput): Promise<FamilyMemberInfo>;
  updateMember(id: string, input: MemberInput): Promise<FamilyMemberInfo>;
  restoreMember(id: string): Promise<void>;
  deleteMember(id: string): Promise<void>;
  listAccountTypes(): Promise<AccountTypeOption[]>;
  createAccountType(input: AccountTypeInput): Promise<AccountTypeOption>;
  updateAccountType(id: string, input: AccountTypeInput): Promise<AccountTypeOption>;
  deleteAccountType(id: string): Promise<void>;
  listCategories(): Promise<Category[]>;
  createCategory(input: CategoryInput): Promise<Category>;
  updateCategory(id: string, input: CategoryInput): Promise<Category>;
  deleteCategory(id: string): Promise<void>;
  listCategoryMappings(): Promise<CategoryMapping[]>;
  createCategoryMapping(input: CategoryMappingInput): Promise<CategoryMapping>;
  updateCategoryMapping(id: string, input: CategoryMappingInput): Promise<CategoryMapping>;
  deleteCategoryMapping(id: string): Promise<void>;
  listAccounts(): Promise<Account[]>;
  listAccountsForMonth(month: string): Promise<Account[]>;
  getMonthlyAssets(month: string): Promise<MonthlyAssets>;
  getMonthlyAssetHistory(end: string, period: MonthlyAssetHistoryPeriod): Promise<MonthlyAssets[]>;
  saveMonthlyAssets(input: SaveMonthlyAssetsInput): Promise<MonthlyAssets>;
  listAssetTrend(): Promise<AssetTrendPoint[]>;
  createAccount(input: CreateAccountInput): Promise<Account>;
  updateAccount(id: string, input: UpdateAccountInput, month?: string): Promise<Account>;
  snapshotAllAccounts(month?: string): Promise<{ date: string; count: number }>;
  listAccountSnapshots(accountId: string): Promise<{ date: string; value: MoneyAmount }[]>;
  listAllSnapshots(filter?: { accountId?: string; from?: string; to?: string }): Promise<AccountSnapshotRecord[]>;
  deleteSnapshot(id: string): Promise<void>;
  deleteAccount(id: string): Promise<void>;
  listTransactions(filter?: { month?: string }): Promise<FinanceTransaction[]>;
  listMonthlyCategoryExpenses(endMonth: string): Promise<MonthlyCategoryExpense[]>;
  listTransactionsPage(filter: TransactionPageFilter): Promise<TransactionPage>;
  listTransactionsForYear(year: string): Promise<FinanceTransaction[]>;
  createTransaction(input: CreateTransactionInput): Promise<FinanceTransaction>;
  updateTransaction(id: string, input: CreateTransactionInput): Promise<FinanceTransaction>;
  confirmTransaction(id: string): Promise<FinanceTransaction>;
  deleteTransaction(id: string): Promise<void>;
  importTransactions(input: ImportTransactionsInput): Promise<ImportTransactionsResult>;
  listBudgets(month?: string): Promise<Budget[]>;
  createBudget(input: CreateBudgetInput): Promise<Budget>;
  updateBudget(id: string, input: CreateBudgetInput): Promise<Budget>;
  deleteBudget(id: string): Promise<void>;
  listHoldings(): Promise<InvestmentHolding[]>;
  listHoldingsForMonth(month: string): Promise<InvestmentHolding[]>;
  snapshotAllInvestments(
    month: string,
    redemptions?: InvestmentRedemptionInput[]
  ): Promise<{ month: string; count: number }>;
  createHolding(input: CreateInvestmentHoldingInput): Promise<InvestmentHolding>;
  updateHolding(id: string, input: CreateInvestmentHoldingInput, month?: string): Promise<InvestmentHolding>;
  updateHoldingProfile(id: string, input: InvestmentHoldingProfileInput): Promise<InvestmentHolding>;
  updateHoldingValuation(id: string, input: InvestmentValuationInput, month?: string): Promise<InvestmentHolding>;
  deleteHolding(id: string): Promise<void>;
  listLiabilities(): Promise<Liability[]>;
  listLiabilitiesForMonth(month: string): Promise<Liability[]>;
  snapshotAllLiabilities(month: string): Promise<{ month: string; count: number }>;
  getMonthlyReview(month: string): Promise<MonthlyReviewStatus>;
  getMonthlySnapshot(month: string): Promise<MonthlySnapshotData>;
  listAnnualSnapshotSummaries(year: string, months?: string[]): Promise<YearlySnapshotInput[]>;
  confirmMonthlySpending(month: string): Promise<MonthlyReviewStatus>;
  createLiability(input: CreateLiabilityInput): Promise<Liability>;
  updateLiability(id: string, input: CreateLiabilityInput, month?: string): Promise<Liability>;
  repayLiability(id: string, input: RepayLiabilityInput, month?: string): Promise<Liability>;
  listLiabilityRepayments(liabilityId: string): Promise<LiabilityRepaymentRecord[]>;
  deleteLiabilityRepayment(id: string): Promise<void>;
  deleteLiability(id: string): Promise<void>;
}
