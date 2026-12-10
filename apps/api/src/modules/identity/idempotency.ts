import { createHash } from "node:crypto";
import type { Request } from "express";
import { db, json, type Tx } from "../../db.js";
import { check } from "../../errors.js";
import type { Actor } from "./security.js";

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, canonical(item)]));
  }
  return value;
}

export function idempotentAction(req: Request, actor: Actor, scope: string, input: unknown, work: (tx: Tx) => Promise<object>,
  transaction?: (work: (tx: Tx) => Promise<ReturnType<typeof json>>) => Promise<ReturnType<typeof json>>) {
  const key = req.get("idempotency-key");
  check(key && /^[a-zA-Z0-9_.:-]{8,100}$/.test(key), "IDEMPOTENCY_REQUIRED", "أرسل مفتاح طلب صالحاً.", 422);
  const fingerprint = createHash("sha256").update(JSON.stringify(canonical(input))).digest("hex");
  const identity = { actorId: actor.id, scope, key };
  const run = async (tx: Tx) => {
    if (!transaction) {
      const lock = JSON.stringify(Object.values(identity));
      await tx.$queryRaw`SELECT 1::int FROM pg_advisory_xact_lock(hashtextextended(${lock}, 20261209))`;
    }
    const saved = await tx.idempotency.findUnique({ where: { actorId_scope_key: identity } });
    if (saved) {
      check(saved.fingerprint === fingerprint, "IDEMPOTENCY_CONFLICT", "استُخدم مفتاح الطلب مع بيانات مختلفة.");
      return saved.response as ReturnType<typeof json>;
    }
    const output = json(await work(tx));
    await tx.idempotency.create({ data: { ...identity, fingerprint, response: output } });
    return output;
  };
  return transaction ? transaction(run) : db.$transaction(run);
}
