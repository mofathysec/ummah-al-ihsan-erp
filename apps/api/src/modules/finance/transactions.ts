import { z } from "zod";
import { decimal, type Tx } from "../../db.js";
import { check, found } from "../../errors.js";
import { accountingDate, amount, date, id, note, short } from "../../validation.js";
import { audit } from "../audit/service.js";
import type { Actor } from "../identity/security.js";
import { assertNoOpenPayment, balances, consumed, reservationUse } from "./funding.js";
import { postJournal, treasuryBalance } from "./ledger.js";

export const transferInput = z.object({ fromId: id, toId: id, amount, date, reference: short });
export const reversalInput = z.object({ date, reason: note });

export async function transfer(tx: Tx, actor: Actor, input: z.infer<typeof transferInput>) {
  check(input.fromId !== input.toId, "SAME_TREASURY", "اختر حسابين مختلفين.", 422);
  const from = found(await tx.treasury.findUnique({ where: { id: input.fromId } }));
  const to = found(await tx.treasury.findUnique({ where: { id: input.toId } }));
  check(from.active && to.active, "INACTIVE_TREASURY", "اختر حسابين نشطين.");
  check((await treasuryBalance(tx, from.id)).gte(input.amount), "CASH_UNAVAILABLE", "الرصيد الدفتري للمصدر غير كافٍ.");
  const row = await tx.transfer.create({ data: { ...input, date: accountingDate(input.date) } });
  const journal = await postJournal(tx, actor.id, row.date, { kind: "TRANSFER", transferId: row.id }, [
    { accountId: to.accountId, treasuryId: to.id, debit: row.amount },
    { accountId: from.accountId, treasuryId: from.id, credit: row.amount },
  ]);
  await audit(tx, actor.id, "TRANSFER", row.id, "POSTED", undefined, { journalId: journal.id });
  return { ...row, journalId: journal.id };
}

export async function reverse(tx: Tx, actor: Actor, journalId: string, input: z.infer<typeof reversalInput>) {
  const journal = found(await tx.journal.findUnique({
    where: { id: journalId },
    include: {
      lines: { include: { statement: true } }, reversal: true,
      receipt: { include: { allocations: true } },
      payment: { include: { expense: true, uses: { include: { reservation: { include: reservationUse } } } } },
    },
  }));
  check(journal.kind !== "REVERSAL" && !journal.reversal, "REVERSAL_STATE", "هذا القيد غير قابل للعكس.");
  const when = accountingDate(input.date);
  check(when >= journal.date, "REVERSAL_DATE", "تاريخ العكس يجب أن يساوي تاريخ القيد الأصلي أو يليه.", 422);
  for (const line of journal.lines) {
    check(!line.statement, "RECONCILED", "ألغ مطابقة الحركة البنكية قبل العكس.");
    if (line.treasuryId && line.debit.gt(0)) check((await treasuryBalance(tx, line.treasuryId)).gte(line.debit),
      "CASH_UNAVAILABLE", "الرصيد الدفتري غير كافٍ لعكس القيد.");
  }
  if (journal.receipt) {
    for (const row of journal.receipt.allocations) {
      const balance = await balances(tx, row.fundId, row.pooled ? null : row.id);
      check(balance.available.gte(row.amount), "RECEIPT_IN_USE", "حرر أو اعكس استخدامات التحصيل أولاً.");
    }
    await tx.receipt.update({ where: { id: journal.receipt.id }, data: { status: "REVERSED" } });
  }
  if (journal.payment) {
    const payment = journal.payment;
    await assertNoOpenPayment(tx, payment.expenseId);
    await tx.payment.update({ where: { id: payment.id }, data: { status: "REVERSED" } });
    if (payment.expense.status === "CANCELLED") {
      for (const use of payment.uses) {
        const reserve = use.reservation;
        const released = reserve.released.plus(use.amount);
        check(released.plus(consumed(reserve).minus(use.amount)).lte(reserve.amount), "RELEASE_LIMIT", "راجع مبالغ الحجز.");
        await tx.reservation.update({ where: { id: reserve.id }, data: { released } });
      }
    }
  }
  const reversal = await postJournal(tx, actor.id, when, { kind: "REVERSAL", reversesId: journalId, reason: input.reason },
    journal.lines.map(line => ({ accountId: line.accountId, treasuryId: line.treasuryId, debit: line.credit, credit: line.debit })));
  const event = { journalId, reversalId: reversal.id };
  if (journal.receiptId) await audit(tx, actor.id, "RECEIPT", journal.receiptId, "REVERSED", input.reason, event);
  if (journal.transferId) await audit(tx, actor.id, "TRANSFER", journal.transferId, "REVERSED", input.reason, event);
  if (journal.payment) {
    await audit(tx, actor.id, "PAYMENT", journal.payment.id, "REVERSED", input.reason, event);
    await audit(tx, actor.id, "EXPENSE", journal.payment.expenseId, "PAYMENT_REVERSED", input.reason, event);
  }
  return { id: reversal.id, number: reversal.number, journalId, date: when, reason: input.reason };
}

export async function reconciliation(tx: Tx, treasuryId: string, page: number, movementPage: number) {
  const pageSize = 30;
  const treasury = found(await tx.treasury.findFirst({ where: { id: treasuryId, kind: "BANK" } }));
  const [statements, movements, statementSum, ledgerSum, unmatchedStatements, unmatchedLedger, statementCount, openStatementCount, openMovementCount] = await Promise.all([
    tx.statement.findMany({ where: { treasuryId }, include: { line: { select: { id: true, journalId: true } } }, orderBy: [{ lineId: { sort: "asc", nulls: "first" } }, { date: "desc" }, { id: "desc" }], skip: (page - 1) * pageSize, take: pageSize }),
    tx.journalLine.findMany({
      where: { treasuryId, statement: null }, include: { journal: { select: { id: true, number: true, date: true, kind: true } } },
      orderBy: [{ journal: { date: "desc" } }, { id: "desc" }], skip: (movementPage - 1) * pageSize, take: pageSize,
    }),
    tx.statement.aggregate({ where: { treasuryId }, _sum: { amount: true } }),
    tx.journalLine.aggregate({ where: { treasuryId }, _sum: { debit: true, credit: true } }),
    tx.statement.aggregate({ where: { treasuryId, lineId: null }, _sum: { amount: true } }),
    tx.journalLine.aggregate({ where: { treasuryId, statement: null }, _sum: { debit: true, credit: true } }),
    tx.statement.count({ where: { treasuryId } }),
    tx.statement.count({ where: { treasuryId, lineId: null } }),
    tx.journalLine.count({ where: { treasuryId, statement: null } }),
  ]);
  const statementTotal = statementSum._sum.amount ?? decimal(0);
  const ledgerTotal = (ledgerSum._sum.debit ?? decimal(0)).minus(ledgerSum._sum.credit ?? decimal(0));
  return {
    treasury, statements,
    unmatchedStatementTotal: unmatchedStatements._sum.amount ?? decimal(0),
    unmatchedLedgerTotal: (unmatchedLedger._sum.debit ?? decimal(0)).minus(unmatchedLedger._sum.credit ?? decimal(0)),
    movements: movements.map(row => ({ ...row, amount: row.debit.minus(row.credit) })),
    page, movementPage, pageSize, statementCount, statementTotal, ledgerTotal, difference: statementTotal.minus(ledgerTotal), openStatementCount, openMovementCount,
  };
}
