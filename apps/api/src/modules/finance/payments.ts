import { Method } from "@prisma/client";
import { z } from "zod";
import { decimal, total, type Tx } from "../../db.js";
import { check, found } from "../../errors.js";
import { accountingDate, amount, date, id, note, short } from "../../validation.js";
import { audit } from "../audit/service.js";
import type { Actor } from "../identity/security.js";
import { compatibleMethod } from "../organization/routes.js";
import { assertNoOpenPayment, fundingStatus, reservationUse, unspent } from "./funding.js";
import { postJournal, postingAccount, treasuryBalance } from "./ledger.js";

export const paymentIntent = z.object({
  amount, treasuryId: id, method: z.enum(Method),
  uses: z.array(z.object({ reservationId: id, amount })).min(1).max(50).optional(),
});
export const paymentDecision = z.discriminatedUnion("action", [
  z.object({ action: z.literal("UNCERTAIN"), reason: note }),
  z.object({ action: z.literal("VOID"), reason: note }),
  z.object({ action: z.literal("POST"), date, reference: short, reason: note.optional() }),
]);

export async function beginPayment(tx: Tx, actor: Actor, expenseId: string, input: z.infer<typeof paymentIntent>) {
  const expense = found(await tx.expense.findUnique({
    where: { id: expenseId }, include: { reserves: { include: reservationUse, orderBy: [{ createdAt: "asc" }, { id: "asc" }] } },
  }));
  check(expense.status === "APPROVED", "APPROVAL_REQUIRED", "اعتمد الطلب قبل بدء الدفع.");
  await assertNoOpenPayment(tx, expenseId);
  const request = decimal(input.amount);
  const funding = fundingStatus(expense.amount, expense.reserves);
  check(funding.outstanding.gte(request), "PAYMENT_LIMIT", "الدفعة تتجاوز المبلغ المتبقي المعتمد.");
  check(funding.reserved.gte(request), "RESERVATION_LIMIT", "احجز تمويلاً كافياً قبل الدفع.");
  const treasury = found(await tx.treasury.findUnique({ where: { id: input.treasuryId } }));
  check(treasury.active, "INACTIVE_TREASURY", "اختر خزينة نشطة.");
  compatibleMethod(input.method, treasury.kind);
  const uses = [];
  if (input.uses) {
    check(new Set(input.uses.map(row => row.reservationId)).size === input.uses.length &&
      total(input.uses, row => decimal(row.amount)).eq(request), "PAYMENT_SPLIT", "توزيعات الدفعة يجب أن تساوي مبلغها.", 422);
    for (const use of input.uses) {
      const reserve = expense.reserves.find(row => row.id === use.reservationId);
      check(reserve && unspent(reserve).gte(use.amount), "RESERVATION_LIMIT", "توزيع الدفعة يتجاوز الحجز المتبقي.", 422);
      uses.push(use);
    }
  } else {
    let remaining = request;
    for (const reserve of expense.reserves) {
      const unused = unspent(reserve);
      if (remaining.isZero()) break;
      if (unused.lte(0)) continue;
      const applied = unused.lte(remaining) ? unused : remaining;
      uses.push({ reservationId: reserve.id, amount: applied.toFixed(2) });
      remaining = remaining.minus(applied);
    }
  }
  check((await treasuryBalance(tx, treasury.id)).gte(request), "CASH_UNAVAILABLE", "الرصيد الدفتري للخزينة غير كافٍ.");
  const payment = await tx.payment.create({ data: {
    amount: request, treasuryId: treasury.id, method: input.method, expenseId, uses: { create: uses },
  } });
  await audit(tx, actor.id, "PAYMENT", payment.id, "PAYMENT_STARTED");
  await audit(tx, actor.id, "EXPENSE", expenseId, "PAYMENT_STARTED", undefined, { paymentId: payment.id });
  return payment;
}

export async function decidePayment(tx: Tx, actor: Actor, paymentId: string, input: z.infer<typeof paymentDecision>) {
  const payment = found(await tx.payment.findUnique({
    where: { id: paymentId }, include: { treasury: true, expense: true, uses: { include: { reservation: { include: reservationUse } } } },
  }));
  check(payment.status === "PENDING" || payment.status === "UNCERTAIN", "PAYMENT_STATE", "هذه الدفعة مغلقة.");
  if (input.action !== "POST") {
    check(input.action !== "UNCERTAIN" || payment.status === "PENDING", "PAYMENT_STATE", "الدفعة قيد التحقيق بالفعل.");
    const status = input.action;
    const updated = await tx.payment.update({ where: { id: paymentId }, data: { status } });
    await audit(tx, actor.id, "PAYMENT", paymentId, status, input.reason);
    await audit(tx, actor.id, "EXPENSE", payment.expenseId, "PAYMENT_" + status, input.reason, { paymentId });
    return updated;
  }
  check(payment.status !== "UNCERTAIN" || input.reason, "INVESTIGATION_REASON", "سجل نتيجة التحقيق قبل إثبات الدفع.", 422);
  check(payment.expense.status === "APPROVED", "APPROVAL_REQUIRED", "طلب الصرف غير معتمد.");
  check(payment.uses.every(use => unspent(use.reservation).gte(use.amount)), "RESERVATION_LIMIT", "راجع تمويل هذه الدفعة.");
  check((await treasuryBalance(tx, payment.treasuryId)).gte(payment.amount), "CASH_UNAVAILABLE", "الرصيد الدفتري للخزينة غير كافٍ.");
  const paid = await tx.payment.aggregate({ where: { expenseId: payment.expenseId, status: "POSTED" }, _sum: { amount: true } });
  check((paid._sum.amount ?? decimal(0)).plus(payment.amount).lte(payment.expense.amount), "PAYMENT_LIMIT", "الدفعة تتجاوز المبلغ المعتمد.");
  const expenseAccount = await postingAccount(tx, "5010");
  const when = accountingDate(input.date);
  const journal = await postJournal(tx, actor.id, when, { kind: "PAYMENT", paymentId }, [
    { accountId: expenseAccount.id, debit: payment.amount },
    { accountId: payment.treasury.accountId, treasuryId: payment.treasuryId, credit: payment.amount },
  ]);
  const updated = await tx.payment.update({ where: { id: paymentId }, data: { status: "POSTED", reference: input.reference, date: when } });
  await audit(tx, actor.id, "PAYMENT", paymentId, "POSTED", input.reason, { journalId: journal.id });
  await audit(tx, actor.id, "EXPENSE", payment.expenseId, "PAYMENT_POSTED", input.reason, { paymentId, journalId: journal.id });
  return { ...updated, journalId: journal.id };
}
