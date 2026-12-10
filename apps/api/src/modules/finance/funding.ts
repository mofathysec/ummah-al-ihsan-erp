import { Prisma } from "@prisma/client";
import { decimal, total, type Money, type Tx } from "../../db.js";
import { check, found } from "../../errors.js";
import { audit } from "../audit/service.js";
import type { Actor } from "../identity/security.js";

export const reservationUse = { uses: { include: { payment: { select: { status: true } } } } } satisfies Prisma.ReservationInclude;
export type Reserved = Prisma.ReservationGetPayload<{ include: typeof reservationUse }>;

export const consumed = (row: Reserved) => total(row.uses.filter(use => use.payment.status === "POSTED"), use => use.amount);
export const unspent = (row: Reserved) => row.amount.minus(row.released).minus(consumed(row));

export async function balances(tx: Tx, fundId: string, allocationId?: string | null) {
  const [income, rows] = await Promise.all([
    tx.receiptAllocation.aggregate({
      where: {
        fundId, receipt: { status: "CONFIRMED" },
        ...(allocationId === null ? { pooled: true } : allocationId ? { id: allocationId, pooled: false } : {}),
      },
      _sum: { amount: true },
    }),
    tx.reservation.findMany({ where: { fundId, allocationId }, include: reservationUse }),
  ]);
  const received = income._sum.amount ?? decimal(0);
  const reserved = total(rows, unspent);
  const paid = total(rows, consumed);
  return { received, reserved, paid, available: received.minus(reserved).minus(paid), remaining: received.minus(paid) };
}

export async function releaseUnused(tx: Tx, expenseId: string) {
  const reserves = await tx.reservation.findMany({ where: { expenseId }, include: reservationUse });
  for (const reserve of reserves) {
    const unused = unspent(reserve);
    if (unused.gt(0)) await tx.reservation.update({ where: { id: reserve.id }, data: { released: reserve.released.plus(unused) } });
  }
}

export async function assertNoOpenPayment(tx: Tx, expenseId: string) {
  check(!await tx.payment.findFirst({ where: { expenseId, status: { in: ["PENDING", "UNCERTAIN"] } }, select: { id: true } }),
    "PAYMENT_UNRESOLVED", "عالج حالة الدفعة الحالية أولاً.");
}

type AllocationChoice = { fundId: string; allocationId?: string; amount: string };

export async function reserveExpense(tx: Tx, actor: Actor, expenseId: string, choices: AllocationChoice[]) {
  const expense = found(await tx.expense.findUnique({
    where: { id: expenseId }, include: { project: { include: { department: true } }, reserves: { include: reservationUse } },
  }));
  check(expense.status === "APPROVED", "APPROVAL_REQUIRED", "اعتمد الطلب قبل حجز التمويل.");
  check(expense.project.active && expense.project.department.active, "PROJECT_INACTIVE", "المشروع أو الإدارة غير نشط.");
  await assertNoOpenPayment(tx, expenseId);
  const commitment = total(expense.reserves, row => row.amount.minus(row.released));
  check(commitment.plus(total(choices, row => decimal(row.amount))).lte(expense.amount), "EXPENSE_LIMIT", "الحجز يتجاوز المبلغ المعتمد المتبقي.");
  const created = [];
  for (const choice of choices) {
    const { fundId, allocationId } = choice;
    const fund = found(await tx.fund.findUnique({ where: { id: fundId }, include: { projects: true } }));
    check(fund.active && (!fund.restriction || fund.projects.some(row => row.projectId === expense.projectId)),
      "INELIGIBLE_FUND", "قيود الصندوق لا تسمح بتمويل هذا المشروع.", 422);
    if (allocationId) {
      const allocation = found(await tx.receiptAllocation.findUnique({ where: { id: allocationId }, include: { receipt: true } }));
      check(allocation.fundId === fundId && !allocation.pooled && allocation.receipt.status === "CONFIRMED" &&
        (!allocation.projectId || allocation.projectId === expense.projectId), "INELIGIBLE_ALLOCATION", "توزيع التحصيل غير متاح للتخصيص.", 422);
    }
    const balance = await balances(tx, fundId, allocationId ?? null);
    check(balance.available.gte(choice.amount), "FUND_UNAVAILABLE", "المبلغ المطلوب يتجاوز التمويل المتاح للمصدر.");
    created.push(await tx.reservation.create({ data: { expenseId, amount: choice.amount, fundId, allocationId } }));
  }
  await audit(tx, actor.id, "EXPENSE", expenseId, "RESERVED", undefined, { reservationIds: created.map(row => row.id) });
  return { id: expenseId, reservations: created };
}

export function fundingStatus(amount: Money, reserves: Reserved[]) {
  const reserved = total(reserves, unspent);
  const paid = total(reserves, consumed);
  return {
    reserved, paid, outstanding: amount.minus(paid),
    fundingStatus: reserved.isZero() ? "NONE" : reserved.plus(paid).eq(amount) ? "FULL" : "PARTIAL",
    paymentStatus: paid.isZero() ? "NONE" : paid.eq(amount) ? "FULL" : "PARTIAL",
  };
}

export function fundBalances(tx: Tx, ids?: string[]) {
  if (ids?.length === 0) return Promise.resolve([]);
  return tx.$queryRaw<{ fundId: string; received: Money; reserved: Money; paid: Money }[]>`
        WITH income AS (
          SELECT a."fundId", sum(a.amount) AS received FROM "ReceiptAllocation" a
          JOIN "Receipt" r ON r.id = a."receiptId" WHERE r.status = 'CONFIRMED' GROUP BY a."fundId"
        ), expense AS (
          SELECT v."fundId", sum(v.amount - v.released) AS committed, sum(coalesce(u.paid, 0)) AS paid
          FROM "Reservation" v LEFT JOIN (
            SELECT u."reservationId", sum(u.amount) AS paid FROM "PaymentUse" u
            JOIN "Payment" p ON p.id = u."paymentId" WHERE p.status = 'POSTED' GROUP BY u."reservationId"
          ) u ON u."reservationId" = v.id GROUP BY v."fundId"
        )
        SELECT f.id AS "fundId", coalesce(i.received, 0) AS received,
          coalesce(e.committed - e.paid, 0) AS reserved, coalesce(e.paid, 0) AS paid
        FROM "Fund" f LEFT JOIN income i ON i."fundId" = f.id LEFT JOIN expense e ON e."fundId" = f.id
        ${ids ? Prisma.sql`WHERE f.id IN (${Prisma.join(ids)})` : Prisma.empty}
      `;
}
