import type { Router } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { db, financialTransaction, total } from "../../db.js";
import { check, found } from "../../errors.js";
import { route } from "../../http.js";
import { accountingDate, amount, date, id, note, pageQuery, pageResult, pageSize, short, signedAmount, skip } from "../../validation.js";
import { actorView, audit, timeline } from "../audit/service.js";
import { financeReaders, financeRoles } from "../identity/security.js";
import { balances, reserveExpense } from "./funding.js";
import { financialAction } from "./ledger.js";
import { beginPayment, decidePayment, paymentDecision, paymentIntent } from "./payments.js";
import { reconciliation, reverse, reversalInput, transfer, transferInput } from "./transactions.js";

const tags = ["Finance"];
const period = z.object({ label: short, start: date, end: date }).refine(value => value.start <= value.end, { path: ["end"] });
const reserve = z.object({ choices: z.array(z.object({ fundId: id, allocationId: id.optional(), amount })).min(1).max(30) });
const statement = z.object({ treasuryId: id, date, amount: signedAmount, reference: short });

export function financeRoutes(router: Router) {
  route(router, "get", "/accounts", { tags, summary: "Chart of accounts", roles: financeReaders }, () => db.account.findMany({ orderBy: { code: "asc" } }));
  route(router, "get", "/periods", { tags, summary: "Open and closed periods", roles: financeReaders }, () => db.period.findMany({ orderBy: { start: "desc" } }));
  route(router, "post", "/periods", { tags, summary: "Open a non-overlapping financial period", roles: ["FINANCE_LEAD"], body: period }, ({ actor, body }) =>
    financialTransaction(async tx => {
      const start = accountingDate(body.start);
      const end = accountingDate(body.end);
      check(!await tx.period.findFirst({ where: { start: { lte: end }, end: { gte: start } } }), "PERIOD_OVERLAP", "الفترات المالية لا تتداخل.");
      const row = await tx.period.create({ data: { label: body.label, start, end } });
      await audit(tx, actor.id, "PERIOD", row.id, "OPENED");
      return row;
    }));
  route(router, "post", "/periods/:id/close", {
    tags, summary: "Close a financial period", roles: ["FINANCE_LEAD"], idempotent: true, body: z.object({ reason: note }),
  }, ({ actor, body, req, id: periodId }) => financialAction(req, actor, "period.close:" + periodId, body, async tx => {
    const current = found(await tx.period.findUnique({ where: { id: periodId } }));
    check(!current.closedAt, "PERIOD_CLOSED", "الفترة مغلقة بالفعل.");
    check(!await tx.payment.findFirst({ where: { status: { in: ["PENDING", "UNCERTAIN"] } } }),
      "PAYMENT_UNRESOLVED", "أغلق التحقيقات والدفعات المعلقة قبل إغلاق الفترة.");
    const row = await tx.period.update({ where: { id: periodId }, data: { closedAt: new Date() } });
    await audit(tx, actor.id, "PERIOD", periodId, "CLOSED", body.reason);
    return row;
  }));
  route(router, "get", "/funds/:id/sources", { tags, summary: "Pooled and specific available funding", roles: financeReaders, query: z.object({ projectId: id.optional() }) }, ({ id: fundId, query }) =>
    db.$transaction(async tx => {
      const fund = found(await tx.fund.findUnique({ where: { id: fundId } }));
      const allocations = await tx.receiptAllocation.findMany({
        where: { fundId, pooled: false, receipt: { status: "CONFIRMED" },
          ...(query.projectId && { OR: [{ projectId: null }, { projectId: query.projectId }] }) },
        include: { receipt: { select: { id: true, number: true } } }, orderBy: { receipt: { number: "desc" } },
      });
      const specific = await Promise.all(allocations.map(async row => ({ ...row, ...await balances(tx, fundId, row.id) })));
      return { fund, pooled: await balances(tx, fundId, null), specific };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead }));
  route(router, "post", "/expenses/:id/reserve", { tags, summary: "Reserve eligible funding", roles: financeRoles, idempotent: true, body: reserve },
    ({ actor, body, req, id: expenseId }) => financialAction(req, actor, "expense.reserve:" + expenseId, body, tx => reserveExpense(tx, actor, expenseId, body.choices)));
  route(router, "post", "/expenses/:id/payments", { tags, summary: "Open one tracked manual payment", roles: financeRoles, idempotent: true, body: paymentIntent },
    ({ actor, body, req, id: expenseId }) => financialAction(req, actor, "payment.intent:" + expenseId, body, tx => beginPayment(tx, actor, expenseId, body)));
  route(router, "post", "/payments/:id/decision", { tags, summary: "Record uncertainty, no debit, or post a verified payment", roles: financeRoles, idempotent: true, body: paymentDecision },
    ({ actor, body, req, id: paymentId }) => financialAction(req, actor, "payment.decision:" + paymentId, body, tx => decidePayment(tx, actor, paymentId, body)));
  route(router, "post", "/transfers", { tags, summary: "Post a transfer between treasuries", roles: financeRoles, idempotent: true, body: transferInput },
    ({ actor, body, req }) => financialAction(req, actor, "transfer", body, tx => transfer(tx, actor, body)));
  route(router, "get", "/journals", {
    tags, summary: "Find journals by number, fund or treasury", roles: financeReaders,
    query: pageQuery.extend({ fundId: id.optional(), treasuryId: id.optional(), movement: z.enum(["receipts", "payments"]).optional() }),
  }, async ({ query }) => {
    const number = Number(query.search);
    const fundId = query.fundId;
    const fundSources: Prisma.JournalWhereInput[] = [
      ...(query.movement === "payments" ? [] : [{ receipt: { allocations: { some: { fundId } } } }]),
      ...(query.movement === "receipts" ? [] : [{ payment: { uses: { some: { reservation: { fundId } } } } }]),
    ];
    const sources = {
      receipt: { select: { allocations: { where: { fundId }, select: { amount: true } } } },
      payment: { select: { uses: { where: { reservation: { fundId } }, select: { amount: true } } } },
    } satisfies Prisma.JournalInclude;
    const where: Prisma.JournalWhereInput = {
      number: query.search ? Number.isInteger(number) && number > 0 && number <= 2147483647 ? number : 0 : undefined,
      lines: query.treasuryId ? { some: { treasuryId: query.treasuryId } } : undefined,
      OR: fundId || query.movement ? [...fundSources, { reverses: { OR: fundSources } }] : undefined,
    };
    const [items, count] = await db.$transaction([
      db.journal.findMany({ where, orderBy: { number: "desc" }, skip: skip(query), take: pageSize, include: { lines: true, reversal: { select: { id: true } }, ...sources, reverses: { select: sources } } }),
      db.journal.count({ where }),
    ]);
    return pageResult(items.map(({ receipt, payment, reverses, ...row }) => {
      const source = reverses ?? { receipt, payment };
      const debits = total(row.lines, line => line.debit);
      const treasuryMovement = total(row.lines.filter(line => line.treasuryId === query.treasuryId), line => line.debit.minus(line.credit));
      const fundMovement = total(source.receipt?.allocations ?? [], entry => entry.amount)
        .minus(total(source.payment?.uses ?? [], entry => entry.amount));
      const movementAmount = query.treasuryId ? treasuryMovement : fundId || query.movement
        ? fundMovement.times(reverses ? -1 : 1) : debits;
      return { ...row, movementAmount };
    }), count, query);
  });
  route(router, "get", "/journals/:id", { tags, summary: "Journal and source-document links", roles: financeReaders }, async ({ id: journalId }) => {
    const row = found(await db.journal.findUnique({
      where: { id: journalId },
      include: {
        period: true, actor: { select: actorView }, lines: { include: { account: true, treasury: { select: { name: true } }, statement: true } },
        receipt: { select: { id: true, number: true, reference: true } },
        payment: { select: { id: true, number: true, expenseId: true, reference: true } },
        transfer: { include: { from: { select: { name: true } }, to: { select: { name: true } } } },
        reverses: { select: { id: true, number: true } }, reversal: { select: { id: true, number: true } },
      },
    }));
    return { ...row, ...(row.transferId && await timeline("TRANSFER", row.transferId)) };
  });
  route(router, "post", "/journals/:id/reverse", { tags, summary: "Post a linked reversal in an open period", roles: ["FINANCE_LEAD"], idempotent: true, body: reversalInput },
    ({ actor, body, req, id: journalId }) => financialAction(req, actor, "journal.reverse:" + journalId, body, tx => reverse(tx, actor, journalId, body)));
  route(router, "get", "/reconciliation/:id", {
    tags, summary: "Bank reconciliation workspace", roles: financeReaders,
    query: pageQuery.pick({ page: true }).extend({ movementPage: pageQuery.shape.page }),
  }, ({ id: treasuryId, query }) =>
    db.$transaction(tx => reconciliation(tx, treasuryId, Number(query.page ?? 1), Number(query.movementPage ?? 1)),
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead }));
  route(router, "get", "/statements/:id", { tags, summary: "Bank statement line and matching history", roles: financeReaders }, async ({ id: statementId }) => {
    const row = found(await db.statement.findUnique({
      where: { id: statementId },
      include: { treasury: true, line: { include: { journal: { select: { id: true, number: true } } } } },
    }));
    return { ...row, ...await timeline("STATEMENT", statementId) };
  });
  route(router, "get", "/statements/:id/candidates", {
    tags, summary: "Unmatched movements in the same account with the same signed amount", roles: financeReaders, query: pageQuery.pick({ page: true }),
  }, async ({ id: statementId, query }) => {
    const row = found(await db.statement.findUnique({ where: { id: statementId } }));
    const positive = row.amount.gt(0);
    const where = { treasuryId: row.treasuryId, statement: null, ...(positive ? { debit: row.amount } : { credit: row.amount.negated() }) };
    const [items, count] = await db.$transaction([
      db.journalLine.findMany({
        where, include: { journal: { select: { id: true, number: true, date: true, kind: true } } },
        orderBy: [{ journal: { date: "desc" } }, { id: "desc" }], skip: skip(query), take: pageSize,
      }),
      db.journalLine.count({ where }),
    ]);
    return pageResult(items.map(line => ({ ...line, amount: line.debit.minus(line.credit) })), count, query);
  });
  route(router, "post", "/statements", { tags, summary: "Enter a signed bank statement line", roles: financeRoles, idempotent: true, body: statement },
    ({ actor, body, req }) => financialAction(req, actor, "statement.create", body, async tx => {
      const bank = found(await tx.treasury.findUnique({ where: { id: body.treasuryId } }));
      check(bank.kind === "BANK", "BANK_REQUIRED", "اختر حساباً بنكياً.", 422);
      const row = await tx.statement.create({ data: { ...body, date: accountingDate(body.date) } });
      await audit(tx, actor.id, "STATEMENT", row.id, "CREATED");
      return row;
    }));
  route(router, "post", "/statements/:id/match", { tags, summary: "Match a statement to a same-bank ledger movement", roles: financeRoles, idempotent: true, body: z.object({ lineId: id }) },
    ({ actor, body, req, id: statementId }) => financialAction(req, actor, "statement.match:" + statementId, body, async tx => {
      const row = found(await tx.statement.findUnique({ where: { id: statementId } }));
      const line = found(await tx.journalLine.findUnique({ where: { id: body.lineId }, include: { statement: true } }));
      check(!row.lineId && !line.statement && row.treasuryId === line.treasuryId && row.amount.eq(line.debit.minus(line.credit)),
        "MATCH_INVALID", "المطابقة تتطلب حركة غير مطابقة بنفس الحساب والمبلغ الموقّع.");
      const updated = await tx.statement.update({ where: { id: statementId }, data: { lineId: line.id } });
      await audit(tx, actor.id, "STATEMENT", row.id, "MATCHED", undefined, { lineId: line.id });
      return updated;
    }));
  route(router, "post", "/statements/:id/unmatch", { tags, summary: "Release a bank match with a reason", roles: financeRoles, idempotent: true, body: z.object({ reason: note }) },
    ({ actor, body, req, id: statementId }) => financialAction(req, actor, "statement.unmatch:" + statementId, body, async tx => {
      const row = found(await tx.statement.findUnique({ where: { id: statementId } }));
      check(row.lineId, "MATCH_INVALID", "السطر غير مطابق.");
      const updated = await tx.statement.update({ where: { id: statementId }, data: { lineId: null } });
      await audit(tx, actor.id, "STATEMENT", row.id, "UNMATCHED", body.reason, { lineId: row.lineId });
      return updated;
    }));
}
