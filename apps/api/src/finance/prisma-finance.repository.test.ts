import { describe, expect, it, vi } from "vitest";
import { PrismaFinanceRepository } from "./prisma-finance.repository";

describe("PrismaFinanceRepository transaction paging", () => {
  it("filters and aggregates transactions in the database", async () => {
    const rows = [{
      id: "transaction-1",
      familyId: "default-family",
      accountId: null,
      categoryId: null,
      date: new Date("2026-06-18T00:00:00.000Z"),
      kind: "expense",
      categoryName: "餐饮",
      memberName: "雄哥",
      amount: "88.00",
      note: null,
      source: "wechat",
      sourceCategory: "餐饮美食",
      confirmedAt: null,
      deletedAt: null,
      createdAt: new Date("2026-06-18T00:00:00.000Z"),
      updatedAt: new Date("2026-06-18T00:00:00.000Z"),
      category: { name: "餐饮" }
    }];
    const findMany = vi.fn(async () => rows);
    const count = vi.fn(async () => 21);
    const aggregate = vi.fn(async () => ({ _sum: { amount: "1688.00" } }));
    const repository = new PrismaFinanceRepository({
      financeTransaction: { findMany, count, aggregate }
    } as never);
    repository.ensureBaseData = async () => undefined;

    const page = await repository.listTransactionsPage({
      month: "2026-06",
      kind: "expense",
      page: 2,
      pageSize: 20,
      category: "餐饮",
      member: "雄哥",
      status: "pending",
      expenseNature: "necessary",
      min: 10,
      max: 500,
      sortBy: "amount",
      sortOrder: "asc"
    });

    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      skip: 20,
      take: 20,
      where: expect.objectContaining({
        kind: "expense",
        categoryName: "餐饮",
        OR: [{ member: { name: "雄哥" } }, { memberId: null, memberName: "雄哥" }],
        confirmedAt: null,
        category: { expenseNature: "necessary" },
        amount: { gte: "10.00", lte: "500.00" }
      }),
      orderBy: [{ amount: "asc" }, { date: "desc" }, { createdAt: "desc" }]
    }));
    expect(page).toEqual({ items: [expect.objectContaining({ id: "transaction-1" })], total: 21, totalAmount: "1688.00" });
  });
});

describe("PrismaFinanceRepository transaction imports", () => {
  it("serializes imports and filters existing platform record keys", async () => {
    const createMany = vi.fn(async ({ data }) => ({ count: data.length }));
    const findMany = vi.fn(async ({ where }) => (
      where.sourceRecordKey?.in
        ? [{ sourceRecordKey: "wechat:id:transaction-1" }]
        : []
    ));
    const executeRaw = vi.fn(async (..._args: unknown[]) => 1);
    const client = {
      category: {
        findMany: vi.fn(async () => [{ id: "category-food", name: "餐饮", kind: "expense" }])
      },
      financeTransaction: {
        findMany,
        createMany
      },
      importJob: { create: vi.fn(async () => ({ id: "job" })) },
      $executeRaw: executeRaw
    };
    const repository = new PrismaFinanceRepository({
      ...client,
      $transaction: vi.fn(async (run: (tx: typeof client) => Promise<unknown>) => run(client))
    } as never);
    repository.ensureBaseData = async () => undefined;

    const result = await repository.importTransactions({
      memberName: "雄哥",
      source: "wechat",
      items: [
        {
          date: "2026-06-27",
          occurredAt: "2026-06-27T13:05:26",
          kind: "expense",
          categoryName: "餐饮",
          sourceCategory: "商户消费",
          amount: "38.83",
          note: "美团",
          sourceRecordId: "transaction-1"
        },
        {
          date: "2026-06-28",
          occurredAt: "2026-06-28T13:05:26",
          kind: "expense",
          categoryName: "餐饮",
          sourceCategory: "商户消费",
          amount: "28.00",
          note: "便利店",
          sourceRecordId: "transaction-2"
        }
      ]
    });

    expect(executeRaw).toHaveBeenCalledTimes(1);
    expect(executeRaw.mock.calls[0]?.[1]).toBe("finance-import:default-family:wechat");
    expect(createMany).toHaveBeenCalledWith({
      data: [expect.objectContaining({ sourceRecordKey: "wechat:id:transaction-2" })]
    });
    expect(result).toEqual({ imported: 1, duplicates: 1 });
  });

  it("skips matching legacy rows that were imported before record keys existed", async () => {
    const createMany = vi.fn(async ({ data }) => ({ count: data.length }));
    const findMany = vi.fn(async ({ where }) => (
      where.sourceRecordKey?.in
        ? []
        : [{
            date: new Date("2026-06-27T00:00:00.000Z"),
            kind: "expense",
            amount: "38.83",
            note: "美团",
            sourceCategory: "商户消费",
            sourceRecordKey: null
          }]
    ));
    const client = {
      category: {
        findMany: vi.fn(async () => [{ id: "category-food", name: "餐饮", kind: "expense" }])
      },
      financeTransaction: {
        findMany,
        createMany
      },
      importJob: { create: vi.fn(async () => ({ id: "job" })) },
      $executeRaw: vi.fn(async () => 1)
    };
    const repository = new PrismaFinanceRepository({
      ...client,
      $transaction: vi.fn(async (run: (tx: typeof client) => Promise<unknown>) => run(client))
    } as never);
    repository.ensureBaseData = async () => undefined;

    const result = await repository.importTransactions({
      memberName: "雄哥",
      source: "wechat",
      items: [
        {
          date: "2026-06-27",
          occurredAt: "2026-06-27T13:05:26",
          kind: "expense",
          categoryName: "餐饮",
          sourceCategory: "商户消费",
          amount: "38.83",
          note: "美团",
          sourceRecordId: "transaction-1"
        },
        {
          date: "2026-06-28",
          occurredAt: "2026-06-28T13:05:26",
          kind: "expense",
          categoryName: "餐饮",
          sourceCategory: "商户消费",
          amount: "28.00",
          note: "便利店",
          sourceRecordId: "transaction-2"
        }
      ]
    });

    expect(createMany).toHaveBeenCalledWith(expect.objectContaining({
      data: [expect.objectContaining({ sourceRecordKey: "wechat:id:transaction-2" })]
    }));
    expect(result).toEqual({ imported: 1, duplicates: 1 });
  });
});

describe("PrismaFinanceRepository liability balances", () => {
  it("stores and returns the initial balance used for repayment progress", async () => {
    const liabilityCreate = vi.fn(async ({ data }) => ({
      id: "liability-1",
      ...data,
      deletedAt: null,
      createdAt: new Date("2026-07-01T00:00:00.000Z"),
      updatedAt: new Date("2026-07-01T00:00:00.000Z")
    }));
    const repository = new PrismaFinanceRepository({
      liability: { create: liabilityCreate }
    } as never);
    repository.ensureBaseData = async () => undefined;

    const liability = await repository.createLiability({
      name: "房贷",
      type: "mortgage",
      ownerName: "雄哥",
      initialBalance: "1000000",
      currentBalance: "800000"
    } as never);

    expect(liabilityCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        initialBalance: "1000000.00",
        currentBalance: "800000.00"
      })
    });
    expect(liability.initialBalance).toBe("1000000.00");
  });

  it("keeps an existing historical repayment arrangement when confirming a monthly review", async () => {
    const upsert = vi.fn();
    const repository = new PrismaFinanceRepository({
      $transaction: async (callback: any) => callback({
      liability: {
        findMany: vi.fn(async () => [{
          id: "liability-1",
          familyId: "default-family",
          name: "招行房贷",
          type: "mortgage",
          ownerName: "雄哥",
          initialBalance: "1000000.00",
          currentBalance: "800000.00",
          monthlyPayment: "6200.00",
          paymentDay: 8,
          repaymentSchedule: "monthly",
          remainingPeriods: 180,
          lender: "招商银行",
          status: "active",
          note: null,
          deletedAt: null,
          createdAt: new Date("2026-07-01T00:00:00.000Z"),
          updatedAt: new Date("2026-07-01T00:00:00.000Z")
        }])
      },
        liabilitySnapshot: { upsert, count: vi.fn(async () => 1) },
        monthlyReview: { upsert: vi.fn() }
      })
    } as never);
    repository.ensureBaseData = async () => undefined;

    await repository.snapshotAllLiabilities("2026-07");

    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ paymentDay: 8, repaymentSchedule: "monthly", status: "active" }),
      update: expect.objectContaining({ confirmedAt: expect.any(Date) })
    }));
  });

  it("uses the selected month's repayment arrangement instead of live liability fields", async () => {
    const repository = new PrismaFinanceRepository({
      liability: {
        findMany: vi.fn(async () => [{
          id: "liability-1",
          familyId: "default-family",
          name: "招行房贷",
          type: "mortgage",
          ownerName: "雄哥",
          initialBalance: "1000000.00",
          currentBalance: "700000.00",
          monthlyPayment: "6800.00",
          paymentDay: 10,
          repaymentSchedule: "flexible",
          remainingPeriods: 120,
          lender: "招商银行",
          status: "active",
          note: null,
          deletedAt: null,
          createdAt: new Date("2026-01-01T00:00:00.000Z"),
          updatedAt: new Date("2026-07-01T00:00:00.000Z")
        }])
      },
      liabilitySnapshot: {
        findMany: vi.fn(async () => [{
          liabilityId: "liability-1",
          month: "2026-06",
          currentBalance: "720000.00",
          monthlyPayment: "6200.00",
          paymentDay: 8,
          repaymentSchedule: "monthly",
          status: "active",
          remainingPeriods: 121
        }])
      }
    } as never);
    repository.ensureBaseData = async () => undefined;

    await expect(repository.listLiabilitiesForMonth("2026-06")).resolves.toEqual([
      expect.objectContaining({
        currentBalance: "720000.00",
        monthlyPayment: "6200.00",
        paymentDay: 8,
        repaymentSchedule: "monthly",
        status: "active",
        remainingPeriods: 121
      })
    ]);
  });
});

describe("PrismaFinanceRepository account edits", () => {
  it("updates current value through the normal account edit path without snapshotting", async () => {
    const accountSnapshotUpsert = vi.fn();
    const accountUpdate = vi.fn(async ({ data }) => ({
      id: "account-1",
      familyId: "default-family",
      name: data.name,
      type: data.type,
      purpose: data.purpose,
      ownerName: data.ownerName,
      currentValue: data.currentValue,
      note: data.note,
      deletedAt: null,
      createdAt: new Date("2026-06-01T00:00:00.000Z"),
      updatedAt: new Date("2026-07-01T00:00:00.000Z")
    }));
    const repository = new PrismaFinanceRepository({
      account: { update: accountUpdate },
      accountSnapshot: { upsert: accountSnapshotUpsert }
    } as never);
    repository.ensureBaseData = async () => undefined;

    const account = await repository.updateAccount("account-1", {
      name: "招商银行卡",
      type: "bankCard",
      purpose: "emergency",
      ownerName: "家庭共同",
      currentValue: "1500",
      note: "更新余额"
    });

    expect(accountUpdate).toHaveBeenCalledWith({
      where: { id: "account-1" },
      data: {
        name: "招商银行卡",
        type: "银行卡",
        purpose: "emergency",
        ownerName: "家庭共同",
        currentValue: "1500.00",
        balanceRecordedAt: expect.any(Date),
        cashBalance: "0.00",
        note: "更新余额"
      }
    });
    expect(account.currentValue).toBe("1500.00");
    expect(account.purpose).toBe("emergency");
    expect(accountSnapshotUpsert).not.toHaveBeenCalled();
  });

  it("corrects the selected historical account snapshot without changing the current value", async () => {
    const accountUpdate = vi.fn(async ({ data }) => ({
      id: "account-1",
      familyId: "default-family",
      name: data.name,
      type: data.type,
      purpose: data.purpose,
      ownerName: data.ownerName,
      currentValue: "1000.00",
      note: data.note,
      deletedAt: null,
      createdAt: new Date("2026-06-01T00:00:00.000Z"),
      updatedAt: new Date("2026-08-01T00:00:00.000Z")
    }));
    const accountSnapshotUpsert = vi.fn();
    const reviewUpsert = vi.fn();
    const client = {
      account: { update: accountUpdate },
      accountSnapshot: { upsert: accountSnapshotUpsert },
      monthlyReview: { upsert: reviewUpsert }
    };
    const repository = new PrismaFinanceRepository({
      ...client,
      $transaction: vi.fn(async (run: (tx: typeof client) => Promise<unknown>) => run(client))
    } as never);
    repository.ensureBaseData = async () => undefined;

    await repository.updateAccount("account-1", {
      name: "招商银行卡",
      type: "bankCard",
      purpose: "emergency",
      ownerName: "雄哥",
      currentValue: "1500",
      note: "修正历史余额"
    }, "2026-07");

    expect(accountUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.not.objectContaining({
        currentValue: expect.anything(),
        cashBalance: expect.anything()
      })
    }));
    expect(accountSnapshotUpsert).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        accountId_date: {
          accountId: "account-1",
          date: new Date("2026-07-31T00:00:00.000Z")
        }
      },
      update: { value: "1500.00", cashBalance: "0.00" }
    }));
    expect(reviewUpsert).toHaveBeenCalledOnce();
  });
});

describe("PrismaFinanceRepository category edits", () => {
  it("renames linked transactions and budgets with the category", async () => {
    const categoryUpdate = vi.fn(async ({ data }) => ({
      id: "category-food",
      familyId: "default-family",
      name: data.name,
      kind: data.kind,
      note: data.note,
      isDefault: true,
      isActive: true,
      createdAt: new Date("2026-06-01T00:00:00.000Z"),
      updatedAt: new Date("2026-07-01T00:00:00.000Z")
    }));
    const transactionUpdateMany = vi.fn(async () => ({ count: 3 }));
    const budgetUpdateMany = vi.fn(async () => ({ count: 1 }));
    const client = {
      category: { update: categoryUpdate },
      financeTransaction: { updateMany: transactionUpdateMany },
      budget: { updateMany: budgetUpdateMany }
    };
    const runTransaction = vi.fn(async (run: (tx: typeof client) => Promise<unknown>) => run(client));
    const repository = new PrismaFinanceRepository({ ...client, $transaction: runTransaction } as never);
    repository.ensureBaseData = async () => undefined;

    const category = await repository.updateCategory("category-food", {
      name: "日常餐饮",
      kind: "expense",
      note: "买菜、外卖、餐馆、饮品",
      expenseNature: "necessary"
    } as never);

    expect(runTransaction).toHaveBeenCalledOnce();
    expect(transactionUpdateMany).toHaveBeenCalledWith({
      where: { familyId: "default-family", categoryId: "category-food" },
      data: { categoryName: "日常餐饮" }
    });
    expect(budgetUpdateMany).toHaveBeenCalledWith({
      where: { familyId: "default-family", categoryId: "category-food" },
      data: { categoryName: "日常餐饮" }
    });
    expect(categoryUpdate).toHaveBeenCalledWith({
      where: { id: "category-food" },
      data: {
        name: "日常餐饮",
        kind: "expense",
        note: "买菜、外卖、餐馆、饮品",
        expenseNature: "necessary"
      }
    });
    expect(category.name).toBe("日常餐饮");
    expect(category.note).toBe("买菜、外卖、餐馆、饮品");
  });

  it("uses the linked category's current name when legacy transaction text is stale", async () => {
    const findMany = vi.fn(async () => [
      {
        id: "transaction-1",
        familyId: "default-family",
        accountId: null,
        categoryId: "category-unclassified",
        date: new Date("2026-06-18T00:00:00.000Z"),
        kind: "expense",
        categoryName: "待分类指出",
        memberName: "家庭共同",
        amount: "88.00",
        note: null,
        deletedAt: null,
        createdAt: new Date("2026-06-18T00:00:00.000Z"),
        updatedAt: new Date("2026-06-18T00:00:00.000Z"),
        category: { name: "待分类支出" }
      }
    ]);
    const repository = new PrismaFinanceRepository({
      financeTransaction: { findMany }
    } as never);
    repository.ensureBaseData = async () => undefined;

    const transactions = await repository.listTransactions({ month: "2026-06" });

    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      include: { category: { select: { name: true } }, member: { select: { name: true } } }
    }));
    expect(transactions[0]?.categoryName).toBe("待分类支出");
  });
});

describe("PrismaFinanceRepository investment account balances", () => {
  const holdingRecord = (overrides: Record<string, unknown> = {}) => ({
    id: "holding-1",
    familyId: "default-family",
    accountId: "account-fund",
    name: "支付宝基金",
    code: "000001",
    type: "fund",
    marketValue: "350.00",
    investedAmount: "300.00",
    profit: "50.00",
    note: null,
    deletedAt: null,
    createdAt: new Date("2026-07-01T00:00:00.000Z"),
    updatedAt: new Date("2026-07-01T00:00:00.000Z"),
    ...overrides
  });

  it("syncs the linked asset account after creating a holding", async () => {
    const accountUpdate = vi.fn(async () => ({}));
    const client = {
      investmentHolding: {
        create: vi.fn(async () => holdingRecord()),
        aggregate: vi.fn(async () => ({ _sum: { marketValue: "350.00" } }))
      },
      account: { findUniqueOrThrow: vi.fn(async () => ({ cashBalance: "0.00" })), update: accountUpdate }
    };
    const repository = new PrismaFinanceRepository({
      ...client,
      $transaction: vi.fn(async (run: (tx: typeof client) => Promise<unknown>) => run(client))
    } as never);
    repository.ensureBaseData = async () => undefined;

    await repository.createHolding({
      accountId: "account-fund",
      name: "支付宝基金",
      code: "000001",
      type: "fund",
      marketValue: "350.00",
      investedAmount: "300.00",
      profit: "50.00"
    });

    expect(accountUpdate).toHaveBeenCalledWith({
      where: { id: "account-fund" },
      data: { currentValue: "350.00" }
    });
  });

  it("keeps cash alongside linked holdings when synchronizing an investment account", async () => {
    const accountUpdate = vi.fn(async () => ({}));
    const client = {
      investmentHolding: {
        create: vi.fn(async () => holdingRecord()),
        aggregate: vi.fn(async () => ({ _sum: { marketValue: "350.00" } }))
      },
      account: { findUniqueOrThrow: vi.fn(async () => ({ cashBalance: "120.00" })), update: accountUpdate }
    };
    const repository = new PrismaFinanceRepository({
      ...client,
      $transaction: vi.fn(async (run: (tx: typeof client) => Promise<unknown>) => run(client))
    } as never);
    repository.ensureBaseData = async () => undefined;

    await repository.createHolding({
      accountId: "account-fund",
      name: "支付宝基金",
      code: "000001",
      type: "fund",
      marketValue: "350.00",
      investedAmount: "300.00",
      profit: "50.00"
    });

    expect(accountUpdate).toHaveBeenCalledWith({
      where: { id: "account-fund" },
      data: { currentValue: "470.00" }
    });
  });

  it("syncs both accounts when a holding moves to another account", async () => {
    const accountUpdate = vi.fn(async () => ({}));
    const client = {
      investmentHolding: {
        findUniqueOrThrow: vi.fn(async () => ({ accountId: "account-old" })),
        update: vi.fn(async () => holdingRecord({ accountId: "account-new" })),
        aggregate: vi.fn(async ({ where }: { where: { accountId: string } }) => ({
          _sum: { marketValue: where.accountId === "account-old" ? null : "350.00" }
        }))
      },
      account: { findUniqueOrThrow: vi.fn(async () => ({ cashBalance: "0.00" })), update: accountUpdate }
    };
    const repository = new PrismaFinanceRepository({
      ...client,
      $transaction: vi.fn(async (run: (tx: typeof client) => Promise<unknown>) => run(client))
    } as never);
    repository.ensureBaseData = async () => undefined;

    await repository.updateHolding("holding-1", {
      accountId: "account-new",
      name: "支付宝基金",
      code: "000001",
      type: "fund",
      marketValue: "350.00",
      investedAmount: "300.00",
      profit: "50.00"
    });

    expect(accountUpdate).toHaveBeenNthCalledWith(1, {
      where: { id: "account-old" },
      data: { currentValue: "0.00" }
    });
    expect(accountUpdate).toHaveBeenNthCalledWith(2, {
      where: { id: "account-new" },
      data: { currentValue: "350.00" }
    });
  });

  it("updates holding profile without changing valuation fields", async () => {
    const holdingUpdate = vi.fn(async () => holdingRecord({ name: "新名称" }));
    const client = {
      investmentHolding: {
        findUniqueOrThrow: vi.fn(async () => ({ accountId: "account-fund" })),
        update: holdingUpdate,
        aggregate: vi.fn(async () => ({ _sum: { marketValue: "350.00" } }))
      },
      account: { findUniqueOrThrow: vi.fn(async () => ({ cashBalance: "0.00" })), update: vi.fn(async () => ({})) }
    };
    const repository = new PrismaFinanceRepository({
      ...client,
      $transaction: vi.fn(async (run: (tx: typeof client) => Promise<unknown>) => run(client))
    } as never);
    repository.ensureBaseData = async () => undefined;

    await repository.updateHoldingProfile("holding-1", {
      accountId: "account-fund",
      name: "新名称",
      code: "000001",
      type: "fund",
      note: "长期持有"
    });

    expect(holdingUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.not.objectContaining({ marketValue: expect.anything(), investedAmount: expect.anything(), profit: expect.anything() })
    }));
  });

  it("updates current valuation without changing holding profile fields", async () => {
    const holdingUpdate = vi.fn(async () => holdingRecord({ marketValue: "420.00", investedAmount: "300.00", profit: "120.00" }));
    const client = {
      investmentHolding: {
        findUniqueOrThrow: vi.fn(async () => holdingRecord()),
        update: holdingUpdate,
        aggregate: vi.fn(async () => ({ _sum: { marketValue: "420.00" } }))
      },
      account: { findUniqueOrThrow: vi.fn(async () => ({ cashBalance: "0.00" })), update: vi.fn(async () => ({})) }
    };
    const repository = new PrismaFinanceRepository({
      ...client,
      $transaction: vi.fn(async (run: (tx: typeof client) => Promise<unknown>) => run(client))
    } as never);
    repository.ensureBaseData = async () => undefined;

    await repository.updateHoldingValuation("holding-1", { marketValue: "420.00", profit: "120.00" });

    expect(holdingUpdate).toHaveBeenCalledWith({
      where: { id: "holding-1" },
      data: { marketValue: "420.00", investedAmount: "300.00", profit: "120.00" }
    });
  });

  it("corrects the selected historical investment snapshot without changing the current value", async () => {
    const holdingUpdate = vi.fn(async () => holdingRecord());
    const snapshotUpsert = vi.fn();
    const accountSnapshotUpsert = vi.fn();
    const reviewUpsert = vi.fn();
    const client = {
      investmentHolding: {
        findUniqueOrThrow: vi.fn(async () => ({ accountId: "account-fund" })),
        update: holdingUpdate,
        findMany: vi.fn(async () => [{ id: "holding-1", marketValue: "350.00" }]),
        aggregate: vi.fn(async () => ({ _sum: { marketValue: "350.00" } }))
      },
      investmentSnapshot: {
        upsert: snapshotUpsert,
        findMany: vi.fn(async () => [{ holdingId: "holding-1", marketValue: "420.00" }])
      },
      accountSnapshot: { findUnique: vi.fn(async () => undefined), upsert: accountSnapshotUpsert },
      monthlyReview: { upsert: reviewUpsert },
      account: { findUniqueOrThrow: vi.fn(async () => ({ cashBalance: "0.00" })), update: vi.fn(async () => ({})) }
    };
    const repository = new PrismaFinanceRepository({
      ...client,
      $transaction: vi.fn(async (run: (tx: typeof client) => Promise<unknown>) => run(client))
    } as never);
    repository.ensureBaseData = async () => undefined;

    await repository.updateHolding("holding-1", {
      accountId: "account-fund",
      name: "支付宝基金",
      code: "000001",
      type: "fund",
      marketValue: "420.00",
      investedAmount: "300.00",
      profit: "120.00"
    }, "2026-07");

    expect(holdingUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.not.objectContaining({ marketValue: expect.anything(), investedAmount: expect.anything(), profit: expect.anything() })
    }));
    expect(snapshotUpsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { holdingId_month: { holdingId: "holding-1", month: "2026-07" } },
      update: expect.objectContaining({ marketValue: "420.00", investedAmount: "300.00" })
    }));
    expect(accountSnapshotUpsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ value: "420.00", cashBalance: "0.00" }),
      update: {}
    }));
    expect(reviewUpsert).toHaveBeenCalledOnce();
  });

  it("syncs the linked account after deleting a holding", async () => {
    const accountUpdate = vi.fn(async () => ({}));
    const client = {
      investmentHolding: {
        findUniqueOrThrow: vi.fn(async () => ({ accountId: "account-fund" })),
        update: vi.fn(async () => holdingRecord({ deletedAt: new Date() })),
        aggregate: vi.fn(async () => ({ _sum: { marketValue: "120.00" } }))
      },
      account: { findUniqueOrThrow: vi.fn(async () => ({ cashBalance: "0.00" })), update: accountUpdate }
    };
    const repository = new PrismaFinanceRepository({
      ...client,
      $transaction: vi.fn(async (run: (tx: typeof client) => Promise<unknown>) => run(client))
    } as never);
    repository.ensureBaseData = async () => undefined;

    await repository.deleteHolding("holding-1");

    expect(accountUpdate).toHaveBeenCalledWith({
      where: { id: "account-fund" },
      data: { currentValue: "120.00" }
    });
  });

  it("derives exact redemption cost and realized profit from the redemption-month contribution total", async () => {
    const snapshotUpsert = vi.fn();
    const reviewUpsert = vi.fn();
    const client = {
      investmentHolding: {
        findMany: vi.fn(async () => [{
          id: "holding-1",
          name: "纳斯达克100",
          investedAmount: "7000.00",
          marketValue: "7600.00",
          profit: "600.00"
        }])
      },
      investmentSnapshot: {
        findMany: vi.fn(async () => [{ holdingId: "holding-1", investedAmount: "10000.00" }]),
        upsert: snapshotUpsert
      },
      monthlyReview: { upsert: reviewUpsert }
    };
    const repository = new PrismaFinanceRepository({
      ...client,
      $transaction: vi.fn(async (run: (tx: typeof client) => Promise<unknown>) => run(client))
    } as never);
    repository.ensureBaseData = async () => undefined;

    await repository.snapshotAllInvestments("2026-08", [{
      holdingId: "holding-1",
      redemptionAmount: "5000.00",
      contributionAmount: "1000.00"
    }]);

    expect(snapshotUpsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({
        contributionAmount: "1000.00",
        redemptionAmount: "5000.00",
        redemptionCost: "4000.00",
        realizedProfit: "1000.00"
      })
    }));
    expect(reviewUpsert).toHaveBeenCalledOnce();
  });

  it("rejects a cost decrease when the redemption amount is missing", async () => {
    const client = {
      investmentHolding: {
        findMany: vi.fn(async () => [{
          id: "holding-1",
          name: "纳斯达克100",
          investedAmount: "7000.00",
          marketValue: "7600.00",
          profit: "600.00"
        }])
      },
      investmentSnapshot: {
        findMany: vi.fn(async () => [{ holdingId: "holding-1", investedAmount: "10000.00" }])
      },
      monthlyReview: { upsert: vi.fn() }
    };
    const repository = new PrismaFinanceRepository({
      ...client,
      $transaction: vi.fn(async (run: (tx: typeof client) => Promise<unknown>) => run(client))
    } as never);
    repository.ensureBaseData = async () => undefined;

    await expect(repository.snapshotAllInvestments("2026-08")).rejects.toThrow(
      "请填写本月赎回到账金额"
    );
  });
});

describe("PrismaFinanceRepository transaction confirmation", () => {
  it("marks an imported transaction confirmed when it is edited", async () => {
    const update = vi.fn(async ({ data }) => ({
      id: "transaction-1",
      familyId: "default-family",
      accountId: null,
      categoryId: "category-food",
      date: data.date,
      kind: data.kind,
      categoryName: data.categoryName,
      memberName: data.memberName,
      amount: data.amount,
      note: data.note,
      source: "wechat",
      sourceCategory: "商户消费",
      confirmedAt: data.confirmedAt,
      deletedAt: null,
      createdAt: new Date(),
      updatedAt: new Date()
    }));
    const repository = new PrismaFinanceRepository({
      category: { findFirst: vi.fn(async () => ({ id: "category-food" })) },
      financeTransaction: { update, findFirstOrThrow: async () => ({}) }
    } as never);
    repository.ensureBaseData = async () => undefined;

    const result = await repository.updateTransaction("transaction-1", {
      date: "2026-06-01",
      kind: "expense",
      categoryName: "餐饮",
      memberName: "雄哥",
      amount: "20.00"
    });

    expect(update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "transaction-1" },
      data: expect.objectContaining({ confirmedAt: expect.any(Date) })
    }));
    expect(result.confirmedAt).toBeDefined();
    expect(result.source).toBe("wechat");
  });

  it("confirms a transaction without changing its other fields", async () => {
    const update = vi.fn(async ({ data }) => ({
      id: "transaction-1",
      familyId: "default-family",
      accountId: null,
      categoryId: "category-food",
      date: new Date("2026-06-01T00:00:00.000Z"),
      kind: "expense",
      categoryName: "餐饮",
      memberName: "雄哥",
      amount: "20.00",
      note: null,
      source: "alipay",
      sourceCategory: "餐饮",
      confirmedAt: data.confirmedAt,
      deletedAt: null,
      createdAt: new Date(),
      updatedAt: new Date()
    }));
    const repository = new PrismaFinanceRepository({ financeTransaction: { update, findFirstOrThrow: async () => ({}) } } as never);
    repository.ensureBaseData = async () => undefined;

    await repository.confirmTransaction("transaction-1");

    expect(update).toHaveBeenCalledWith({
      where: { id: "transaction-1" },
      data: { confirmedAt: expect.any(Date) }
    });
  });
});

describe("PrismaFinanceRepository snapshot queries", () => {
  it("distinguishes a missing monthly balance from a recorded zero", async () => {
    const savedAt = new Date("2020-07-31T02:00:00.000Z");
    const account = {
      id: "account-cash",
      name: "现金",
      ownerName: "雄哥",
      createdAt: new Date("2020-06-01T00:00:00.000Z"),
      monthlyProfits: [{ month: "2020-07", value: "-3.00" }],
      snapshots: [{ date: new Date("2020-06-30T00:00:00.000Z"), value: "50.00" }]
    };
    const client = {
      monthlyReview: { findMany: vi.fn(async () => [{ month: "2020-07", assetsConfirmedAt: savedAt }]) },
      account: { findMany: vi.fn(async () => [account]) }
    };
    const repository = new PrismaFinanceRepository({
      $transaction: async (run: (tx: typeof client) => Promise<unknown>) => run(client)
    } as never);
    repository.ensureBaseData = async () => undefined;

    await expect(repository.getMonthlyAssets("2020-07")).resolves.toMatchObject({
      total: null,
      cumulativeProfit: "-3.00",
      accounts: [{ balance: null, previousBalance: "50.00", cumulativeProfit: "-3.00" }]
    });
    await expect(repository.saveMonthlyAssets({
      month: "2020-07", savedAt: null, balances: [{ accountId: account.id, value: "0" }]
    })).rejects.toMatchObject({ status: 409 });
    account.snapshots.push({ date: new Date("2020-07-31T00:00:00.000Z"), value: "0.00" });
    await expect(repository.getMonthlyAssets("2020-07")).resolves.toMatchObject({
      total: "0.00", accounts: [{ balance: "0.00" }]
    });
  });

  it("uses converted balances for itemized months and the archived total for an aggregate-only month", async () => {
    const snapshot = (date: string, value: string) => ({ date: new Date(date), value });
    const reviews = ["2020-07", "2020-08", "2020-09"].map((month) => ({
      month, assetsConfirmedAt: new Date(month + "-20")
    }));
    const client = {
      monthlyReview: { findMany: async () => reviews },
      account: { findMany: async () => [
        { id: "portfolio", name: "旧账户", ownerName: "成员", createdAt: new Date("2020-06-01"),
          deletedAt: new Date("2020-09-25"), _count: { convertedAssets: 1 }, monthlyProfits: [],
          snapshots: [snapshot("2020-08-31", "80.00")] },
        { id: "asset", name: "基金", ownerName: "成员", createdAt: new Date("2020-09-25"),
          deletedAt: null, legacyPortfolioId: "portfolio", _count: { convertedAssets: 0 }, monthlyProfits: [],
          snapshots: [snapshot("2020-07-31", "70.00"), snapshot("2020-09-30", "90.00")] }
      ] }
    };
    const repository = new PrismaFinanceRepository({
      $transaction: (run: (tx: typeof client) => Promise<unknown>) => run(client)
    } as never);
    repository.ensureBaseData = async () => undefined;
    const result = await repository.getMonthlyAssetHistory("2020-09", 3);
    expect(result.map(({ total, accounts }) => [total, accounts.map((a) => a.id)])).toEqual([
      ["70.00", ["asset"]], ["80.00", ["portfolio"]], ["90.00", ["asset"]]
    ]);
  });

  it("returns a chronological series without filling the months between saved balances", async () => {
    const dates = ["2020-06-30", "2020-08-31"];
    const client = {
      monthlyReview: { findMany: vi.fn(async () => dates.map((date) => ({
        month: date.slice(0, 7), assetsConfirmedAt: new Date(date)
      }))) },
      account: { findMany: vi.fn(async () => [{
        id: "account-cash", name: "现金", ownerName: "雄哥",
        createdAt: new Date("2020-06-01"), deletedAt: null,
        monthlyProfits: [{ month: "2020-08", value: "0.00" }],
        snapshots: dates.map((date, index) => ({ date: new Date(date), value: index ? "0.00" : "12.50" }))
      }]) }
    };
    const repository = new PrismaFinanceRepository({
      $transaction: async (run: (tx: typeof client) => Promise<unknown>) => run(client)
    } as never);
    repository.ensureBaseData = async () => undefined;

    const result = await repository.getMonthlyAssetHistory("2020-08", 3);
    expect(result.map(({ month, total }) => [month, total])).toEqual([
      ["2020-06", "12.50"], ["2020-07", null], ["2020-08", "0.00"]
    ]);
    expect(result.map(({ cumulativeProfit }) => cumulativeProfit)).toEqual([undefined, undefined, "0.00"]);
    expect(client.account.findMany).toHaveBeenCalledOnce();
  });

  it("uses live account values for the current month instead of an older snapshot", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-07-16T03:00:00.000Z"));
    const accountFindMany = vi.fn(async () => [{
      id: "account-fund",
      familyId: "default-family",
      name: "支付宝基金",
      type: "基金",
      ownerName: "雄哥",
      currentValue: "18834.86",
      note: null,
      deletedAt: null,
      createdAt: new Date("2026-07-01T00:00:00.000Z"),
      updatedAt: new Date("2026-07-16T02:00:00.000Z")
    }]);
    const snapshotFindMany = vi.fn(async () => [{
      accountId: "account-fund",
      value: "19036.60"
    }]);
    const repository = new PrismaFinanceRepository({
      account: { findMany: accountFindMany },
      accountSnapshot: { findMany: snapshotFindMany }
    } as never);
    repository.ensureBaseData = async () => undefined;

    try {
      await expect(repository.listAccountsForMonth("2026-07")).resolves.toEqual([
        expect.objectContaining({ name: "支付宝基金", currentValue: "18834.86" })
      ]);
      expect(snapshotFindMany).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("marks historical accounts and holdings as unreviewed when the selected month has no snapshot", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-08-01T03:00:00.000Z"));
    const repository = new PrismaFinanceRepository({
      account: {
        findMany: vi.fn(async () => [{
          id: "account-fund",
          familyId: "default-family",
          name: "支付宝基金",
          type: "基金",
          ownerName: "雄哥",
          currentValue: "1000.00",
          cashBalance: "80.00",
          cumulativeProfit: "75.00",
          monthlyProfits: [{ value: "62.00" }],
          note: null,
          deletedAt: null,
          createdAt: new Date("2026-06-01T00:00:00.000Z"),
          updatedAt: new Date("2026-08-01T00:00:00.000Z")
        }]
        )
      },
      accountSnapshot: {
        findMany: vi.fn(async () => [{
          accountId: "account-fund",
          date: new Date("2026-06-30T00:00:00.000Z"),
          value: "900.00",
          cashBalance: "60.00"
        }])
      },
      investmentHolding: {
        findMany: vi.fn(async () => [{
          id: "holding-1",
          familyId: "default-family",
          accountId: "account-fund",
          name: "支付宝基金",
          code: "000001",
          type: "fund",
          marketValue: "350.00",
          investedAmount: "300.00",
          profit: "50.00",
          note: null,
          deletedAt: null,
          createdAt: new Date("2026-06-01T00:00:00.000Z"),
          updatedAt: new Date("2026-08-01T00:00:00.000Z")
        }])
      },
      investmentSnapshot: { findMany: vi.fn(async () => []) }
    } as never);
    repository.ensureBaseData = async () => undefined;

    try {
      await expect(repository.listAccountsForMonth("2026-07")).resolves.toEqual([
        expect.objectContaining({ currentValue: "0.00", cashBalance: "0.00", cumulativeProfit: "62.00", snapshotStatus: "missing", balanceRecordedAt: undefined })
      ]);
      await expect(repository.listHoldingsForMonth("2026-07")).resolves.toEqual([
        expect.objectContaining({ snapshotStatus: "missing" })
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("returns exact monthly snapshots with previous-month changes and no live-data fallback", async () => {
    const accountFindMany = vi.fn()
      .mockResolvedValueOnce([
        {
          accountId: "a1",
          value: "1000.00",
          account: { name: "招商银行卡", type: "银行卡", ownerName: "雄哥" }
        }
      ])
      .mockResolvedValueOnce([
        {
          accountId: "a1",
          value: "800.00",
          account: { name: "招商银行卡", type: "银行卡", ownerName: "雄哥" }
        }
      ]);
    const liabilityFindMany = vi.fn()
      .mockResolvedValueOnce([
        {
          liabilityId: "l1",
          currentBalance: "300.00",
          monthlyPayment: "50.00",
          remainingPeriods: 6,
          liability: { name: "车贷", ownerName: "雄哥" }
        }
      ])
      .mockResolvedValueOnce([
        {
          liabilityId: "l1",
          currentBalance: "350.00",
          liability: { name: "车贷", ownerName: "雄哥" }
        }
      ]);
    const investmentFindMany = vi.fn()
      .mockResolvedValueOnce([
        {
          holdingId: "h1",
          investedAmount: "400.00",
          marketValue: "500.00",
          contributionAmount: "80.00",
          redemptionAmount: "100.00",
          redemptionCost: "80.00",
          realizedProfit: "20.00",
          holding: { name: "指数基金", code: "000001", account: { name: "基金账户" } }
        }
      ])
      .mockResolvedValueOnce([
        {
          holdingId: "h1",
          investedAmount: "400.00",
          marketValue: "450.00",
          contributionAmount: "0.00",
          redemptionAmount: "0.00",
          redemptionCost: "0.00",
          realizedProfit: "0.00",
          holding: { name: "指数基金", code: "000001", account: { name: "基金账户" } }
        }
      ])
      .mockResolvedValueOnce([
        {
          month: "2026-06",
          holdingId: "h1",
          investedAmount: "400.00",
          marketValue: "450.00",
          contributionAmount: "0.00",
          redemptionAmount: "0.00",
          redemptionCost: "0.00",
          realizedProfit: "0.00"
        },
        {
          month: "2026-07",
          holdingId: "h1",
          investedAmount: "400.00",
          marketValue: "500.00",
          contributionAmount: "80.00",
          redemptionAmount: "100.00",
          redemptionCost: "80.00",
          realizedProfit: "20.00"
        }
      ]);
    const repository = new PrismaFinanceRepository({
      $transaction: function (fn: (db: unknown) => unknown) { return fn(this); },
      account: { findMany: vi.fn(async () => [{
        id: "a1", createdAt: new Date("2026-01-01"), monthlyProfits: [],
        snapshots: [{ date: new Date("2026-06-30"), value: "800" }, { date: new Date("2026-07-31"), value: "1000" }]
      }]) },
      monthlyReview: {
        findMany: vi.fn(async () => ["2026-06","2026-07"].map(month => ({ month, assetsConfirmedAt: new Date("2026-08-01") }))),
        findUnique: vi.fn(async () => ({
          spendingConfirmedAt: new Date(),
          incomeConfirmedAt: new Date(),
          assetsConfirmedAt: new Date(),
          liabilitiesConfirmedAt: new Date(),
          investmentsConfirmedAt: new Date(),
          reviewCompletedAt: new Date()
        }))
      },
      accountSnapshot: { findMany: accountFindMany },
      liabilitySnapshot: { findMany: liabilityFindMany },
      investmentSnapshot: { findMany: investmentFindMany }
    } as never);
    repository.ensureBaseData = async () => undefined;

    await expect((repository as any).getMonthlySnapshot("2026-07")).resolves.toEqual({
      month: "2026-07",
      review: {
        revision: 0,
        month: "2026-07",
        spending: true,
        income: true,
        assets: true,
        liabilities: true,
        investments: true,
        review: true
      },
      summary: {
        totalAssets: "1000.00",
        totalLiabilities: "300.00",
        netAssets: "700.00",
        investmentMarketValue: "500.00",
        investmentProfit: "100.00",
        investmentContribution: "80.00",
        investmentRedemption: "100.00",
        investmentPeriodProfit: "70.00",
        investmentPeriodReturnRate: 15.91,
        investmentYearProfit: "70.00",
        investmentYearReturnRate: 15.91,
        investmentCumulativeProfit: "120.00",
        investmentCumulativeReturnRate: 25,
        netAssetsChange: "250.00"
      },
      assets: [
        {
          accountId: "a1",
          accountName: "招商银行卡",
          accountType: "银行卡",
          ownerName: "雄哥",
          value: "1000.00",
          change: "200.00"
        }
      ],
      liabilities: [
        {
          liabilityId: "l1",
          liabilityName: "车贷",
          ownerName: "雄哥",
          currentBalance: "300.00",
          monthlyPayment: "50.00",
          remainingPeriods: 6,
          change: "-50.00"
        }
      ],
      investments: [
        {
          holdingId: "h1",
          holdingName: "指数基金",
          code: "000001",
          accountName: "基金账户",
          investedAmount: "400.00",
          marketValue: "500.00",
          profit: "100.00",
          returnRate: 25,
          contributionAmount: "80.00",
          redemptionAmount: "100.00",
          redemptionCost: "80.00",
          realizedProfit: "20.00",
          periodProfit: "70.00",
          periodReturnRate: 15.91,
          change: "50.00"
        }
      ]
    });
  });

  it("lists all snapshots with account names and applies date filter", async () => {
    const findMany = vi.fn(async () => [
      { id: "s1", accountId: "a1", date: new Date("2026-07-01T00:00:00.000Z"), value: "100.00" },
      { id: "s2", accountId: "a2", date: new Date("2026-07-02T00:00:00.000Z"), value: "200.00" }
    ]);
    const accountFindMany = vi.fn(async () => [
      { id: "a1", name: "支付宝", ownerName: "雄哥" },
      { id: "a2", name: "微信", ownerName: "瑶雯" }
    ]);
    const repository = new PrismaFinanceRepository({
      accountSnapshot: { findMany, upsert: vi.fn(), delete: vi.fn() },
      account: { findMany: accountFindMany }
    } as never);
    repository.ensureBaseData = async () => undefined;

    const result = await repository.listAllSnapshots({ from: "2026-07-01", to: "2026-07-02" });

    expect(findMany).toHaveBeenCalledWith({
      where: {
        familyId: "default-family",
        date: {
          gte: new Date("2026-07-01T00:00:00.000Z"),
          lte: new Date("2026-07-02T00:00:00.000Z")
        }
      },
      orderBy: { date: "asc" }
    });
    expect(result).toEqual([
      { id: "s1", accountId: "a1", accountName: "支付宝", ownerName: "雄哥", date: "2026-07-01", value: "100.00" },
      { id: "s2", accountId: "a2", accountName: "微信", ownerName: "瑶雯", date: "2026-07-02", value: "200.00" }
    ]);
  });

  it("skips snapshots whose account has been deleted", async () => {
    const findMany = vi.fn(async () => [
      { id: "s1", accountId: "a1", date: new Date("2026-07-01T00:00:00.000Z"), value: "100.00" },
      { id: "s2", accountId: "a-gone", date: new Date("2026-07-02T00:00:00.000Z"), value: "200.00" }
    ]);
    const accountFindMany = vi.fn(async () => [{ id: "a1", name: "支付宝", ownerName: "雄哥" }]);
    const repository = new PrismaFinanceRepository({
      accountSnapshot: { findMany, upsert: vi.fn(), delete: vi.fn() },
      account: { findMany: accountFindMany }
    } as never);
    repository.ensureBaseData = async () => undefined;

    const result = await repository.listAllSnapshots();
    expect(result).toEqual([
      { id: "s1", accountId: "a1", accountName: "支付宝", ownerName: "雄哥", date: "2026-07-01", value: "100.00" }
    ]);
  });

  it("deletes a snapshot by id", async () => {
    const deleteFn = vi.fn(async () => ({}));
    const repository = new PrismaFinanceRepository({
      accountSnapshot: { findMany: vi.fn(), upsert: vi.fn(), delete: deleteFn }
    } as never);
    repository.ensureBaseData = async () => undefined;

    await repository.deleteSnapshot("s1");
    expect(deleteFn).toHaveBeenCalledWith({ where: { id: "s1" } });
  });
});
