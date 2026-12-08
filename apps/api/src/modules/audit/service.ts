import { Prisma, RecordKind } from "@prisma/client";
import { db, Tx } from "../../db.js";

export const actorView = { id: true, name: true } satisfies Prisma.UserSelect;
export function audit(tx: Tx, actorId: string, kind: RecordKind, recordId: string, action: string, reason?: string, data?: Prisma.InputJsonValue) {
  return tx.auditEvent.create({ data: { actorId, kind, recordId, action, reason, data } });
}

export async function timeline(kind: RecordKind, recordId: string) {
  const [events, attachments] = await Promise.all([
    db.auditEvent.findMany({ where: { kind, recordId }, orderBy: { number: "asc" }, include: { actor: { select: actorView } } }),
    db.attachment.findMany({
      where: { kind, recordId },
      orderBy: { createdAt: "asc" },
      select: { id: true, filename: true, mediaType: true, bytes: true, createdAt: true },
    }),
  ]);
  return { events, attachments };
}
