import { createHash } from "node:crypto";
import type { Request } from "express";
import { Prisma, type SourceKind } from "@prisma/client";
import { decimal, financialTransaction, json, total, type Money, type Tx } from "../../db.js";
import { check, found } from "../../errors.js";
import type { Actor } from "../identity/security.js";

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, canonical(item)]));
  }
  return value;
}

export function financialAction<T extends object>(req: Request, actor: Actor, scope: string, input: unknown, work: (tx: Tx) => Promise<T>) {
  const key = req.get("idempotency-key");
  check(key && /^[a-zA-Z0-9_.:-]{8,100}$/.test(key), "IDEMPOTENCY_REQUIRED", "أرسل مفتاح طلب صالحاً.", 422);
  const fingerprint = createHash("sha256").update(JSON.stringify(canonical(input))).digest("hex");
  const identity = { actorId: actor.id, scope, key };
  return financialTransaction(async tx => {
    const saved = await tx.idempotency.findUnique({ where: { actorId_scope_key: identity } });
    if (saved) {
      check(saved.fingerprint === fingerprint, "IDEMPOTENCY_CONFLICT", "استُخدم مفتاح الطلب مع بيانات مختلفة.");
      return saved.response;
    }
    const output = json(await work(tx));
    await tx.idempotency.create({ data: { ...identity, fingerprint, response: output } });
    return output;
  });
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
