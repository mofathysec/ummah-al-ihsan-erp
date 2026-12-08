import type { Request, Response, Router } from "express";
import multer from "multer";
import { pipeline } from "node:stream/promises";
import type { RecordKind } from "@prisma/client";
import { config } from "../../config.js";
import { db, financialTransaction, type Tx } from "../../db.js";
import { check, found } from "../../errors.js";
import { route } from "../../http.js";
import { audit } from "../audit/service.js";
import { receiptScope } from "../fundraising/service.js";
import { employeeScope, leaveScope } from "../hr/service.js";
import { financeReaders, financeRoles, permits, type Actor } from "../identity/security.js";
import { expenseScope } from "../operations/service.js";
import { localStorage } from "./storage.js";

const tags = ["Documents"];
const targets = [
  ["receipts", "RECEIPT"], ["expenses", "EXPENSE"], ["employees", "EMPLOYEE"],
  ["leave", "LEAVE"], ["payments", "PAYMENT"], ["transfers", "TRANSFER"],
] as const;
const receive = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 0, parts: 2 } }).single("file");

async function authorize(tx: Tx, actor: Actor, kind: RecordKind, recordId: string, writing = false) {
  switch (kind) {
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

function mediaType(data: Buffer) {
  if (data.subarray(0, 5).toString() === "%PDF-") return "application/pdf";
  if (data.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))) return "image/png";
  if (data.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex"))) return "image/jpeg";
  return "";
}

function upload(req: Request, res: Response) {
  return new Promise<void>((resolve, reject) => {
    receive(req, res, error => {
      if (error) reject(Object.assign(new Error("أرفق ملفاً واحداً بحجم لا يتجاوز ٥ ميغابايت."), { status: 422, code: "ATTACHMENT_UPLOAD" }));
      else resolve();
    });
  });
}

export function documentRoutes(router: Router) {
  for (const [path, kind] of targets) {
    route(router, "post", "/" + path + "/:id/attachments", { tags, summary: "Attach a private PDF, JPEG, or PNG", multipart: true }, async ({ req, res, actor, id }) => {
      await authorize(db, actor, kind, id, true);
      await upload(req, res);
      const file = req.file;
      check(file, "ATTACHMENT_REQUIRED", "اختر مستنداً.", 422);
      const type = mediaType(file.buffer);
      check(type && type === file.mimetype, "ATTACHMENT_TYPE", "نوع المستند غير مسموح.", 422);
      const filename = Buffer.from(file.originalname, "latin1").toString("utf8").replace(/[\u0000-\u001f\u007f/\\]/g, "").slice(0, 160) || "document";
      const storage = localStorage(config().uploads);
      const storageId = await storage.put(file.buffer);
      try {
        return await financialTransaction(async tx => {
          if (kind === "LEAVE" || kind === "EMPLOYEE") await tx.$queryRaw`SELECT 1::int FROM pg_advisory_xact_lock(20261208, 2)`;
          await authorize(tx, actor, kind, id, true);
          const row = await tx.attachment.create({
            data: { kind, recordId: id, actorId: actor.id, storageId, filename, mediaType: type, bytes: file.size },
            select: { id: true, filename: true, mediaType: true, bytes: true },
          });
          await audit(tx, actor.id, kind, id, "ATTACHMENT_ADDED", undefined, { attachmentId: row.id });
          return row;
        });
      } catch (error) {
        await storage.remove(storageId).catch(() => undefined);
        throw error;
      }
    });
  }
  route(router, "get", "/attachments/:id", { tags, summary: "Download attachment after parent authorization", download: "application/octet-stream" }, async ({ actor, res, id }) => {
    const file = found(await db.attachment.findUnique({ where: { id } }));
    await authorize(db, actor, file.kind, file.recordId);
    res.attachment(file.filename).type("application/octet-stream").set("Content-Length", String(file.bytes));
    await pipeline(localStorage(config().uploads).open(file.storageId), res);
  });
}
