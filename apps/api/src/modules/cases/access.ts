import type { Prisma, Role } from "@prisma/client";
import { db, type Tx } from "../../db.js";
import { check, found } from "../../errors.js";
import type { Actor } from "../identity/security.js";

export const caseManagers: Role[] = ["CASE_MANAGER"];
export const projectActors: Role[] = ["OPERATIONS", "PROJECT_LEAD"];
export const reportActors: Role[] = [...caseManagers, ...projectActors, "DIRECTOR", "FUNDRAISER"];

export const caseScope = (actor: Actor): Prisma.CaseFileWhereInput => ({ assigneeId: actor.id });
export const projectScope = (actor: Actor): Prisma.ProjectWhereInput => ({
  OR: [{ leadId: actor.id }, { caseLeadId: actor.id }, { memberships: { some: { userId: actor.id } } }],
});
export function referralScope(actor: Actor): Prisma.CaseReferralWhereInput {
  if (actor.role === "CASE_MANAGER") return { case: caseScope(actor) };
  if (projectActors.includes(actor.role)) return { project: projectScope(actor) };
  return {};
}

export function access(actor: Actor, tx: Tx = db) {
  return tx.caseAccess.findUnique({ where: { userId: actor.id } });
}

export async function ownedCase(tx: Tx, actor: Actor, id: string, write = false) {
  if (write) await tx.$queryRaw`SELECT id FROM "CaseFile" WHERE id = ${id} FOR UPDATE`;
  return found(await tx.caseFile.findFirst({ where: { id, ...caseScope(actor) } }));
}

export async function lockReferral(tx: Tx, actor: Actor, id: string) {
  const ref = found(await tx.caseReferral.findFirst({ where: { id, ...referralScope(actor) }, select: { caseId: true } }));
  await tx.$queryRaw`SELECT id FROM "CaseFile" WHERE id = ${ref.caseId} FOR UPDATE`;
  return found(await tx.caseReferral.findFirst({ where: { id, ...referralScope(actor) }, include: { case: true, field: true } }));
}

export function openCase(record: { status: string }) {
  check(record.status === "OPEN", "CASE_NOT_OPEN", "افتح ملف الحالة قبل بدء الإجراء.");
}

export async function caseAttachmentAccess(tx: Tx, actor: Actor, kind: "CASE_FILE" | "CASE_REFERRAL", id: string, writing: boolean) {
  if (kind === "CASE_REFERRAL" && actor.role === "PROJECT_LEAD") {
    const row = writing
      ? await lockReferral(tx, actor, id)
      : found(await tx.caseReferral.findFirst({ where: { id, ...referralScope(actor) }, include: { case: true } }));
    if (writing) {
      openCase(row.case);
      check(row.state === "ACCEPTED" || row.state === "DELIVERED", "REFERRAL_NOT_ACCEPTED", "اقبل الإحالة قبل إرفاق دليل.");
    }
    return;
  }
  check(actor.role === "CASE_MANAGER" && (await access(actor, tx))?.attachments,
    "ATTACHMENT_SCOPE", "المستند غير متاح.", 404);
  const caseId = kind === "CASE_FILE" ? id : found(await tx.caseReferral.findFirst({
    where: { id, ...referralScope(actor) }, select: { caseId: true },
  })).caseId;
  const row = await ownedCase(tx, actor, caseId, writing);
  if (writing) check(row.status !== "CLOSED", "CASE_CLOSED", "أعد فتح الملف قبل إرفاق مستند.");
}
