import {
  decimalToMoney,
  moneyToCents,
  centsToMoney,
  monthDateWhere,
  businessMonthEnd,
  currentFinanceMonth,
  isCurrentMonth,
  parseDate,
  formatDate
} from "./finance-values";
import { paidByMonth } from "./obligations";
import { BadRequestException, ConflictException, Inject, Injectable } from "@nestjs/common";
import type { Prisma, Liability as DbLiability, LiabilityRepayment as DbLiabilityRepayment } from "@prisma/client";
import { normalizeMoney } from "@family-finance/shared";
import type { Liability, LiabilityRepaymentRecord } from "@family-finance/shared";
import { PrismaService } from "../prisma.service";
import type { CreateLiabilityInput, RepayLiabilityInput } from "./finance.types";

const DEFAULT_FAMILY_ID = "default-family";
@Injectable()
export class LiabilityLedger {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}
  async listLiabilities(): Promise<Liability[]> {
    const liabilities = await this.prisma.liability.findMany({
      where: { familyId: DEFAULT_FAMILY_ID, deletedAt: null },
      include: { mortgage: { select: { id: true } }, repayments: { select: { date: true, amount: true } } },
      orderBy: { createdAt: "asc" }
    });
    return liabilities.map(mapLiability);
  }

  async listLiabilitiesForMonth(month: string): Promise<Liability[]> {
    if (isCurrentMonth(month)) return this.listLiabilities();
    const [liabilities, snapshots] = await Promise.all([
      this.prisma.liability.findMany({
        where: {
          familyId: DEFAULT_FAMILY_ID,
          AND: [
            { OR: [{ createdAt: { lt: businessMonthEnd(month) } }, { snapshots: { some: { month } } }] },
            { OR: [{ deletedAt: null }, { deletedAt: { gte: businessMonthEnd(month) } }] }
          ]
        },
        include: { mortgage: { select: { id: true } }, repayments: { select: { date: true, amount: true } } },
        orderBy: { createdAt: "asc" }
      }),
      this.prisma.liabilitySnapshot.findMany({ where: { familyId: DEFAULT_FAMILY_ID, month } })
    ]);
    const snapshotByLiability = new Map(snapshots.map((snapshot) => [snapshot.liabilityId, snapshot]));
    return liabilities.map((liability) => {
      const snapshot = snapshotByLiability.get(liability.id);
      if (!snapshot)
        return {
          ...mapLiability(liability),
          currentBalance: "0.00",
          monthlyPayment: undefined,
          snapshotStatus: "missing" as const
        };
      return {
        ...mapLiability(liability),
        snapshotStatus: "available" as const,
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
    const liability = await this.prisma.liability.create({
      data: {
        familyId: DEFAULT_FAMILY_ID,
        name: input.name,
        type: input.type,
        ownerName: input.ownerName,
        initialBalance: normalizeMoney(input.initialBalance ?? input.currentBalance),
        currentBalance: normalizeMoney(input.currentBalance),
        monthlyPayment: input.monthlyPayment === undefined ? null : normalizeMoney(input.monthlyPayment),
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

  private async requireIndependentLiability(id: string) {
    const row = await this.prisma.liability.findFirstOrThrow({
      where: { id, familyId: DEFAULT_FAMILY_ID, deletedAt: null },
      select: { mortgage: { select: { id: true } } }
    });
    if (row.mortgage) throw new ConflictException("该负债由房贷公积金管理，请在房贷页面操作");
  }

  async updateLiability(id: string, input: CreateLiabilityInput, month?: string): Promise<Liability> {
    await this.requireIndependentLiability(id);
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
        monthlyPayment: input.monthlyPayment === undefined ? null : normalizeMoney(input.monthlyPayment),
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

  // A partial payment only closes a period when the cumulative paid amount
  // reaches the installment, or the remaining balance is paid in full.
  async repayLiability(id: string, input: RepayLiabilityInput, month?: string): Promise<Liability> {
    await this.requireIndependentLiability(id);
    const repaymentMonth = month ?? input.date.slice(0, 7);
    const amount = normalizeMoney(input.amount);
    const amountCents = moneyToCents(amount);
    const historical = !isCurrentMonth(repaymentMonth);
    const updated = await this.prisma.$transaction(
      async (tx) => {
        const liability = await tx.liability.findFirstOrThrow({
          where: { id, familyId: DEFAULT_FAMILY_ID, deletedAt: null }
        });
        const existingSnapshot = historical
          ? await tx.liabilitySnapshot.findUnique({
              where: { liabilityId_month: { liabilityId: id, month: repaymentMonth } }
            })
          : null;
        if (historical && !existingSnapshot) throw new BadRequestException("请先录入该月还款前的负债余额");
        const source = existingSnapshot ?? liability;
        const sourceBalance = moneyToCents(decimalToMoney(source.currentBalance));
        if (amountCents > sourceBalance) throw new BadRequestException("还款金额不能大于当前余额");
        const balanceCents = sourceBalance - amountCents;
        const settled = balanceCents === 0;
        const paid = await monthPayments(tx, id, repaymentMonth);
        const installment = source.monthlyPayment ? moneyToCents(decimalToMoney(source.monthlyPayment)) : 0;
        const closePeriod = !installment || (paid < installment && (paid + amountCents >= installment || settled));
        const remaining =
          source.remainingPeriods === null ? null : Math.max(0, source.remainingPeriods - Number(closePeriod));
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

        if (!historical) {
          const live = await tx.liability.update({
            where: { id },
            data: { currentBalance: centsToMoney(balanceCents), remainingPeriods: remaining, status }
          });
          return mapLiability(live);
        }
        return mapLiabilitySnapshot(liability, snapshot);
      },
      { isolationLevel: "Serializable" }
    );
    return updated;
  }

  async listLiabilityRepayments(liabilityId: string): Promise<LiabilityRepaymentRecord[]> {
    const repayments = await this.prisma.liabilityRepayment.findMany({
      where: { liabilityId, familyId: DEFAULT_FAMILY_ID },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }]
    });
    return repayments.map(mapLiabilityRepayment);
  }

  async deleteLiabilityRepayment(id: string): Promise<void> {
    await this.prisma.$transaction(
      async (tx) => {
        const repayment = await tx.liabilityRepayment.findFirstOrThrow({
          where: { id, familyId: DEFAULT_FAMILY_ID },
          include: { liability: { include: { mortgage: true } } }
        });
        if (repayment.liability.mortgage) throw new ConflictException("请在房贷公积金中更正还款");
        const month = formatDate(repayment.date).slice(0, 7);
        const amountCents = moneyToCents(decimalToMoney(repayment.amount));
        const snapshot = await tx.liabilitySnapshot.findUniqueOrThrow({
          where: { liabilityId_month: { liabilityId: repayment.liabilityId, month } }
        });
        const paid = await monthPayments(tx, repayment.liabilityId, month);
        const installment = snapshot.monthlyPayment ? moneyToCents(decimalToMoney(snapshot.monthlyPayment)) : 0;
        const reopen = Number(
          !installment || (paid - amountCents < installment && (paid >= installment || snapshot.status === "paidOff"))
        );
        if (repayment.appliedToLive) {
          const liability = repayment.liability;
          const currentBalance = centsToMoney(moneyToCents(decimalToMoney(liability.currentBalance)) + amountCents);
          const remainingPeriods = liability.remainingPeriods === null ? null : liability.remainingPeriods + reopen;
          await tx.liability.update({
            where: { id: liability.id },
            data: {
              currentBalance,
              remainingPeriods,
              status: liability.status === "paidOff" ? "active" : liability.status
            }
          });
        }
        const currentBalance = centsToMoney(moneyToCents(decimalToMoney(snapshot.currentBalance)) + amountCents);
        const remainingPeriods = snapshot.remainingPeriods === null ? null : snapshot.remainingPeriods + reopen;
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
      },
      { isolationLevel: "Serializable" }
    );
  }

  async deleteLiability(id: string): Promise<void> {
    await this.requireIndependentLiability(id);
    await this.prisma.liability.update({ where: { id }, data: { deletedAt: new Date() } });
  }

  async snapshotAllLiabilities(month: string): Promise<{ month: string; count: number }> {
    if (month > currentFinanceMonth()) throw new BadRequestException("未来月份还不能盘点");
    return this.prisma.$transaction(
      async (tx) => {
        const liabilities = await tx.liability.findMany({
          include: { mortgage: { select: { id: true } } },
          where: {
            familyId: DEFAULT_FAMILY_ID,
            OR: [{ deletedAt: null }, { deletedAt: { gte: businessMonthEnd(month) } }],
            createdAt: { lt: businessMonthEnd(month) }
          }
        });
        if (!isCurrentMonth(month) && liabilities.length) {
          const saved = await tx.liabilitySnapshot.count({
            where: { month, liabilityId: { in: liabilities.map((row) => row.id) } }
          });
          if (saved !== liabilities.length) throw new BadRequestException("请逐项录入历史月份的余额后再确认");
        }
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
              ...(isCurrentMonth(month) && !liability.mortgage
                ? {
                    currentBalance: liability.currentBalance,
                    monthlyPayment: liability.monthlyPayment,
                    paymentDay: liability.paymentDay,
                    repaymentSchedule: liability.repaymentSchedule,
                    status: liability.status,
                    remainingPeriods: liability.remainingPeriods
                  }
                : {}),
              confirmedAt: new Date()
            }
          });
        }
        await tx.monthlyReview.upsert({
          where: { familyId_month: { familyId: DEFAULT_FAMILY_ID, month } },
          create: { familyId: DEFAULT_FAMILY_ID, month, liabilitiesConfirmedAt: new Date() },
          update: { liabilitiesConfirmedAt: new Date(), reviewCompletedAt: null, revision: { increment: 1 } }
        });
        return { month, count: liabilities.length };
      },
      { isolationLevel: "Serializable" }
    );
  }
}
function mapLiability(
  liability: DbLiability & {
    mortgage?: { id: string } | null;
    repayments?: Pick<DbLiabilityRepayment, "date" | "amount">[];
  }
): Liability {
  return {
    id: liability.id,
    mortgageId: liability.mortgage?.id,
    paidByMonth: paidByMonth(liability.repayments ?? []),
    name: liability.name,
    type: liability.type,
    ownerName: liability.ownerName,
    initialBalance: liability.initialBalance === null ? undefined : decimalToMoney(liability.initialBalance),
    currentBalance: decimalToMoney(liability.currentBalance),
    monthlyPayment: liability.monthlyPayment === null ? undefined : decimalToMoney(liability.monthlyPayment),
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

async function monthPayments(tx: Prisma.TransactionClient, liabilityId: string, month: string) {
  const totals = await tx.liabilityRepayment.aggregate({
    where: { familyId: DEFAULT_FAMILY_ID, liabilityId, ...monthDateWhere(month) },
    _sum: { amount: true }
  });
  return totals._sum.amount ? moneyToCents(decimalToMoney(totals._sum.amount)) : 0;
}
