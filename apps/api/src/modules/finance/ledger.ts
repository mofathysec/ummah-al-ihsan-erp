import type { Request } from "express";
import { Prisma, type SourceKind } from "@prisma/client";
import { decimal, financialTransaction, total, type Money, type Tx } from "../../db.js";
import { check, found } from "../../errors.js";
import { idempotentAction } from "../identity/idempotency.js";
import type { Actor } from "../identity/security.js";

export function financialAction<T extends object>(req: Request, actor: Actor, scope: string, input: unknown, work: (tx: Tx) => Promise<T>) {
  return idempotentAction(req, actor, scope, input, work, financialTransaction);
}

type Line = { accountId: string; treasuryId?: string | null; debit?: Money; credit?: Money };
type Source = { kind: SourceKind; receiptId?: string; paymentId?: string; transferId?: string; reversesId?: string; reason?: string };

export async function postJournal(tx: Tx, actorId: string, date: Date, source: Source, lines: Line[]) {
  const period = await tx.period.findFirst({ where: { start: { lte: date }, end: { gte: date }, closedAt: null } });
  check(period, "CLOSED_PERIOD", "لا توجد فترة مالية مفتوحة لهذا التاريخ.");
  check(lines.length >= 2 && total(lines, line => line.debit ?? decimal(0)).eq(total(lines, line => line.credit ?? decimal(0))),
    "UNBALANCED", "القيد المحاسبي غير متوازن.");
  return tx.journal.create({ data: { ...source, date, actorId, periodId: period.id, lines: { create: lines } }, include: { lines: true } });
}

export async function postingAccount(tx: Tx, code: "4010" | "5010") {
  return found(await tx.account.findUnique({ where: { code } }));
}

export async function treasuryBalance(tx: Tx, treasuryId: string) {
  const sums = await tx.journalLine.aggregate({ where: { treasuryId }, _sum: { debit: true, credit: true } });
  return (sums._sum.debit ?? decimal(0)).minus(sums._sum.credit ?? decimal(0));
}

export function journalSummary() {
  return {
    id: true, number: true, date: true, kind: true, reason: true, createdAt: true,
    reversal: { select: { id: true, number: true, date: true, reason: true } },
  } satisfies Prisma.JournalSelect;
}
