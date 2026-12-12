type MoneyAmount = string;

export type ExpenseNature = "fixed" | "necessary" | "flexible" | "goal";
export type RecurringCashflowKind = "income" | "expense";
export type MonthlyActionStatus = "pending" | "completed" | "cancelled";
export type MonthlyReviewState = "draft" | "ready" | "completed";

export interface RecurringCashflow {
  id: string;
  name: string;
  kind: RecurringCashflowKind;
  amount: MoneyAmount;
  dayOfMonth: number;
  memberName?: string;
  accountId?: string;
  categoryId?: string;
  categoryName?: string;
  expenseNature?: ExpenseNature;
  includedThroughMonth?: string;
  startMonth?: string;
  endMonth?: string;
  isActive: boolean;
}

export interface MonthlyReviewAction {
  id: string;
  month: string;
  title: string;
  ownerName?: string;
  dueDate?: string;
  targetAmount?: MoneyAmount;
  status: MonthlyActionStatus;
}

export interface MonthlyReviewCheck {
  key: string;
  label: string;
  complete: boolean;
  detail?: string;
  severity: "required" | "warning";
}

export interface MonthlyReviewChange {
  key: string;
  label: string;
  currentAmount: MoneyAmount;
  previousAmount: MoneyAmount;
  changeAmount: MoneyAmount;
  changeRate?: number;
  tone: "positive" | "negative" | "neutral";
}

export interface MonthlyReviewContent {
  summary?: string;
  good?: string;
  improve?: string;
  nextFocus?: string;
}

export interface MonthlyReviewDetail {
  month: string;
  state: MonthlyReviewState;
  status: {
    revision?: number;
    income: boolean;
    spending: boolean;
    assets: boolean;
    liabilities: boolean;
    investments: boolean;
    review: boolean;
  };
  content: MonthlyReviewContent;
  checks: MonthlyReviewCheck[];
  changes: MonthlyReviewChange[];
  actions: MonthlyReviewAction[];
}
