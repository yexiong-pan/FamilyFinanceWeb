import { ConflictException, NotFoundException } from "@nestjs/common";
import type { LiabilitySnapshot, Prisma } from "@prisma/client";

export interface RepaymentBefore {
  repaymentId: string;
  balance: string;
  status: LiabilitySnapshot["status"];
  periods: number | null;
  snapshot: {
    currentBalance: string;
    monthlyPayment: string | null;
    paymentDay: number | null;
    repaymentSchedule: LiabilitySnapshot["repaymentSchedule"];
    remainingPeriods: number | null;
    status: LiabilitySnapshot["status"];
    confirmedAt: string;
  } | null;
  funds: Array<{
    id: string;
    date: string;
    basic: string;
    supplementary: string;
    afterBasic: string;
    afterSupplementary: string;
  }>;
}

// Only a repayment with a complete before-image can be reversed. Never infer
// historical fund balances from today's plan or match repayments by free text.
export async function reverseLatestRepayment(
  tx: Prisma.TransactionClient,
  familyId: string,
  mortgageId: string,
  id: string
) {
  const record = await tx.mortgageMonthlyRepayment.findFirst({
    where: { id, mortgageId, mortgage: { familyId, deletedAt: null } },
    include: { mortgage: true, loanPartRepayments: true }
  });
  if (!record) throw new NotFoundException("本期还款不存在，请刷新");
  if (!record.reversalData) throw new ConflictException("历史还款缺少原始余额，不能自动撤销");
  const before = record.reversalData as unknown as RepaymentBefore;
  const { liabilityId } = record.mortgage;
  if (
    (await tx.mortgageMonthlyRepayment.count({ where: { mortgageId, dueDate: { gt: record.dueDate } } })) ||
    (await tx.liabilitySnapshot.count({ where: { liabilityId, month: { gt: record.month } } }))
  ) {
    throw new ConflictException("已有后续还款或负债快照，仅能更正最近一期");
  }
  for (const fund of before.funds) {
    const later = await tx.providentFundAccountTransaction.count({
      where: {
        accountId: fund.id,
        date: { gte: record.dueDate },
        OR: [{ mortgageMonthlyRepaymentId: null }, { mortgageMonthlyRepaymentId: { not: id } }],
        createdAt: { gte: record.createdAt }
      }
    });
    if (later) throw new ConflictException("共享公积金账户已有后续交易，请先核对");
    const change = await tx.providentFundAccount.updateMany({
      where: {
        id: fund.id,
        familyId,
        balanceUpdatedOn: record.dueDate,
        basicBalance: fund.afterBasic,
        supplementaryBalance: fund.afterSupplementary
      },
      data: {
        balanceUpdatedOn: new Date(fund.date),
        basicBalance: fund.basic,
        supplementaryBalance: fund.supplementary
      }
    });
    if (!change.count) throw new ConflictException("公积金余额已调整，不能自动撤销");
  }
  for (const part of record.loanPartRepayments) {
    await tx.mortgageLoanPart.update({
      where: { id: part.loanPartId, mortgageId },
      data: { outstandingPrincipal: { increment: part.principal }, remainingPeriods: { increment: 1 } }
    });
  }
  const parts = await tx.mortgageLoanPart.aggregate({ where: { mortgageId }, _sum: { outstandingPrincipal: true } });
  if (!parts._sum.outstandingPrincipal?.equals(before.balance))
    throw new ConflictException("贷款分段与原负债不符，请先核对");
  await tx.liability.update({
    where: { id: liabilityId },
    data: {
      currentBalance: before.balance,
      status: before.status,
      remainingPeriods: before.periods
    }
  });
  const where = { liabilityId_month: { liabilityId, month: record.month } };
  if (before.snapshot) await tx.liabilitySnapshot.update({ where, data: before.snapshot });
  else await tx.liabilitySnapshot.delete({ where });
  await tx.liabilityRepayment.delete({ where: { id: before.repaymentId, liabilityId } });
  if (record.selfFundAmount.gt(0)) {
    const bank = await tx.financeTransaction.updateMany({
      where: { familyId, sourceRecordKey: `mortgage:${id}:bank`, amount: record.selfFundAmount, deletedAt: null },
      data: { deletedAt: new Date() }
    });
    if (bank.count !== 1) throw new ConflictException("银行卡补款无法核对，已取消撤销");
  }
  await tx.mortgageLoanPartRepayment.deleteMany({ where: { monthlyRepaymentId: id } });
  await tx.providentFundAccountTransaction.deleteMany({ where: { mortgageMonthlyRepaymentId: id } });
  await tx.mortgageMonthlyRepayment.delete({ where: { id } });
  await tx.monthlyReview.updateMany({
    where: { familyId, month: record.month },
    data: { liabilitiesConfirmedAt: null, reviewCompletedAt: null, revision: { increment: 1 } }
  });
  return { id, month: record.month };
}
