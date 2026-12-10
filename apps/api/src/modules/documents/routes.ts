import type { Router } from "express";
import { pipeline } from "node:stream/promises";
import type { RecordKind } from "@prisma/client";
import { config } from "../../config.js";
import { db, financialTransaction, type Tx } from "../../db.js";
import { check, found } from "../../errors.js";
import { route } from "../../http.js";
import { audit } from "../audit/service.js";
import { projectAttachmentAccess } from "../projects/progress.js";
import { caseAttachmentAccess } from "../cases/access.js";
import { receiptScope } from "../fundraising/service.js";
import { employeeScope, leaveScope } from "../hr/service.js";
import { financeReaders, financeRoles, permits, type Actor } from "../identity/security.js";
import { expenseScope } from "../operations/service.js";
import { localStorage } from "./storage.js";
import { saveAttachment, withUploadedFile } from "./upload.js";

const tags = ["Documents"];
const targets = [
  ["receipts", "RECEIPT"], ["expenses", "EXPENSE"], ["employees", "EMPLOYEE"],
  ["leave", "LEAVE"], ["payments", "PAYMENT"], ["transfers", "TRANSFER"],
  ["cases", "CASE_FILE"], ["case-referrals", "CASE_REFERRAL"],
  ["case-followups", "CASE_FOLLOWUP"], ["project-stages", "PROJECT_STAGE"], ["project-updates", "PROJECT_UPDATE"],
] as const;

async function authorize(tx: Tx, actor: Actor, kind: RecordKind, recordId: string, writing = false) {
  switch (kind) {
    case "PROJECT_STAGE":
    case "PROJECT_UPDATE":
      return projectAttachmentAccess(tx, actor, kind, recordId, writing);
    case "CASE_FOLLOWUP": {
      const row = found(await tx.caseFollowup.findUnique({ where: { id: recordId }, select: { caseId: true } }));
      return caseAttachmentAccess(tx, actor, "CASE_FILE", row.caseId, writing);
    }
    case "CASE_FILE":
    case "CASE_REFERRAL":
      return caseAttachmentAccess(tx, actor, kind, recordId, writing);
    case "RECEIPT": {
      const row = found(await tx.receipt.findFirst({ where: { AND: [{ id: recordId }, receiptScope(actor)] } }));
      if (writing) check(
        (row.creatorId === actor.id && ["DRAFT", "RETURNED"].includes(row.status)) || financeRoles.includes(actor.role),
        "ATTACHMENT_WRITE", "إضافة المستند غير متاحة في هذه الحالة.", 403);
      break;
    }
    case "EXPENSE": {
      const row = found(await tx.expense.findFirst({ where: { AND: [{ id: recordId }, expenseScope(actor)] } }));
      if (writing) check(
        (row.creatorId === actor.id && ["DRAFT", "RETURNED"].includes(row.status)) || financeRoles.includes(actor.role),
        "ATTACHMENT_WRITE", "إضافة المستند غير متاحة في هذه الحالة.", 403);
      break;
    }
    case "EMPLOYEE": {
      found(await tx.employee.findFirst({ where: { AND: [employeeScope(actor), { id: recordId, ...(actor.role !== "HR" && { userId: actor.id }) }] } }));
      if (writing) permits(actor, ["HR"]);
      break;
    }
    case "LEAVE": {
      const row = found(await tx.leaveRequest.findFirst({ where: { AND: [{ id: recordId }, leaveScope(actor)] }, include: { employee: true } }));
      if (writing) check(row.employee.userId === actor.id && ["DRAFT", "RETURNED"].includes(row.status),
        "ATTACHMENT_WRITE", "يضيف صاحب الطلب المستند قبل التقديم.", 403);
      break;
    }
    case "PAYMENT": {
      found(await tx.payment.findFirst({ where: { id: recordId, expense: expenseScope(actor) } }));
      if (writing) permits(actor, financeRoles);
      break;
    }
    case "TRANSFER": {
      permits(actor, writing ? financeRoles : financeReaders);
      found(await tx.transfer.findUnique({ where: { id: recordId } }));
      break;
    }
    default:
      check(false, "ATTACHMENT_SCOPE", "المستند غير متاح.", 404);
  }
}

export function documentRoutes(router: Router) {
  for (const [path, kind] of targets) {
    route(router, "post", "/" + path + "/:id/attachments", { tags, summary: "Attach a private PDF, JPEG, or PNG", multipart: true }, async ({ req, res, actor, id }) => {
      const operational = kind.startsWith("CASE_") || kind.startsWith("PROJECT_");
      await authorize(db, actor, kind, id, !operational);
      return withUploadedFile(req, res, file => {
        const save = async (tx: Tx) => {
          if (kind === "LEAVE" || kind === "EMPLOYEE") await tx.$queryRaw`SELECT 1::int FROM pg_advisory_xact_lock(20261208, 2)`;
          await authorize(tx, actor, kind, id, true);
          const row = await saveAttachment(tx, kind, id, actor.id, file);
          if (kind === "CASE_REFERRAL") {
            const referral = found(await tx.caseReferral.findUnique({ where: { id }, select: { caseId: true } }));
            await audit(tx, actor.id, "CASE_FILE", referral.caseId, "CASE_REFERRAL_EVIDENCE_ADDED", undefined, { referralId: id });
          }
          return row;
        };
        return operational ? db.$transaction(save) : financialTransaction(save);
      });
    });
  }
  route(router, "get", "/attachments/:id", { tags, summary: "Download attachment after parent authorization", download: "application/octet-stream" }, async ({ actor, res, id }) => {
    const file = found(await db.attachment.findUnique({ where: { id } }));
    await authorize(db, actor, file.kind, file.recordId);
    res.attachment(file.filename).type("application/octet-stream").set("Content-Length", String(file.bytes));
    await pipeline(localStorage(config().uploads).open(file.storageId), res);
  });
}
