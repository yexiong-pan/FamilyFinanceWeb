import { BadRequestException, ConflictException, Controller, Get, Inject, Param, Post, Body } from "@nestjs/common";
import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { normalizeMoney, type ImportTransactionsResult } from "@family-finance/shared";
import type { ImportTransactionsInput } from "./finance.types";
import { PrismaService } from "../prisma.service";
import { OwnerOnly } from "../auth/access-policy";
import { buildImportRecordKey, buildLegacyImportKey } from "./import-deduplication";
import { parseDate } from "./finance-values";

const DEFAULT_FAMILY_ID = "default-family";

export function importBill(db: PrismaService, input: ImportTransactionsInput): Promise<ImportTransactionsResult> {
  return db.$transaction(async (tx) => {
    const importLockKey = `finance-import:${DEFAULT_FAMILY_ID}:${input.source}`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${importLockKey}))`;
    if (input.accountId) {
      await tx.account.findFirstOrThrow({
        where: { id: input.accountId, familyId: DEFAULT_FAMILY_ID, deletedAt: null }
      });
    }

    const dates = input.items.map((item) => parseDate(item.date));
    const recordKeys = input.items.map((item) => buildImportRecordKey(input.source, item));
    const existingKeyRows =
      recordKeys.length === 0
        ? []
        : await tx.financeTransaction.findMany({
            where: {
              familyId: DEFAULT_FAMILY_ID,
              sourceRecordKey: { in: recordKeys }
            },
            select: { sourceRecordKey: true }
          });
    const existingKeys = new Set(
      existingKeyRows.map((row) => row.sourceRecordKey).filter((key): key is string => Boolean(key))
    );
    const legacyRows =
      dates.length === 0
        ? []
        : await tx.financeTransaction.findMany({
            where: {
              familyId: DEFAULT_FAMILY_ID,
              source: input.source,
              sourceRecordKey: null,
              deletedAt: null,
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

    const categories = await tx.category.findMany({
      where: { familyId: DEFAULT_FAMILY_ID, isActive: true },
      select: { id: true, name: true, kind: true }
    });
    const byName = new Map(categories.map((c) => [c.kind + ":" + c.name, c]));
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
        const fallback =
          byName.get(item.kind + ":" + item.categoryName) ??
          byName.get(item.kind === "expense" ? "expense:待分类支出" : "income:待分类收入");
        if (!fallback) throw new BadRequestException("请先启用待分类类别");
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

    if (rows.length) {
      const job = await tx.importJob.create({
        data: {
          familyId: DEFAULT_FAMILY_ID,
          fileName: input.source,
          status: "completed",
          totalRows: input.items.length,
          successRows: rows.length
        }
      });
      const stamp = new Date();
      for (const row of rows) Object.assign(row, { importJobId: job.id, createdAt: stamp, updatedAt: stamp });
    }
    const created = rows.length === 0 ? { count: 0 } : await tx.financeTransaction.createMany({ data: rows });
    return {
      imported: created.count,
      duplicates
    };
  });
}

const selection = {
  id: true,
  fileName: true,
  createdAt: true,
  transactions: {
    where: { deletedAt: null },
    orderBy: { id: "asc" },
    select: { id: true, date: true, createdAt: true, updatedAt: true, confirmedAt: true }
  }
} satisfies Prisma.ImportJobSelect;

function preview(job: Prisma.ImportJobGetPayload<{ select: typeof selection }>) {
  const eligible = job.transactions.filter(
    (row) => !row.confirmedAt && row.createdAt.getTime() === row.updatedAt.getTime()
  );
  return {
    id: job.id,
    source: job.fileName,
    date: job.createdAt.toISOString(),
    months: [...new Set(eligible.map((row) => row.date.toISOString().slice(0, 7)))].sort(),
    count: eligible.length,
    protected: job.transactions.length - eligible.length,
    version: createHash("sha256").update(JSON.stringify(job.transactions)).digest("hex")
  };
}

@Controller("transaction-imports")
export class TransactionImportsController {
  constructor(@Inject(PrismaService) private readonly db: PrismaService) {}

  @Get()
  @OwnerOnly()
  async recent() {
    const jobs = await this.db.importJob.findMany({
      where: { familyId: DEFAULT_FAMILY_ID, status: "completed", transactions: { some: { deletedAt: null } } },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: selection
    });
    return jobs.map(preview);
  }

  @Post(":id/undo")
  @OwnerOnly()
  async undo(@Param("id") id: string, @Body() input: { version: string }) {
    return this.db.$transaction(
      async (tx) => {
        const job = await tx.importJob.findFirstOrThrow({
          where: { id, familyId: DEFAULT_FAMILY_ID, status: "completed" },
          select: selection
        });
        const current = preview(job);
        if (current.version !== input?.version || !current.count) throw new ConflictException("批次已变动，请重新预览");
        const changes = await tx.financeTransaction.updateMany({
          where: {
            familyId: DEFAULT_FAMILY_ID,
            importJobId: id,
            deletedAt: null,
            confirmedAt: null,
            updatedAt: { equals: tx.financeTransaction.fields.createdAt }
          },
          data: { deletedAt: new Date(), sourceRecordKey: null }
        });
        if (changes.count !== current.count) throw new ConflictException("流水已变动，撤销已取消");
        await tx.importJob.update({ where: { id }, data: { status: "undone" } });
        return { id, count: changes.count };
      },
      { isolationLevel: "Serializable" }
    );
  }
}
