import type { Request, Response } from "express";
import type { RecordKind } from "@prisma/client";
import multer from "multer";
import { config } from "../../config.js";
import type { Tx } from "../../db.js";
import { check } from "../../errors.js";
import { audit } from "../audit/service.js";
import { localStorage } from "./storage.js";

const limits = { fileSize: 5 * 1024 * 1024, files: 1, fieldSize: 16 * 1024 };
const receiveFile = multer({ storage: multer.memoryStorage(), limits: { ...limits, fields: 0, parts: 2 } }).single("file");
const receiveFileAndDetails = multer({ storage: multer.memoryStorage(), limits: { ...limits, fields: 1, parts: 3 } }).single("file");

export type StoredUpload = { filename: string; bytes: number; mediaType: string; storageId: string };

function mediaType(data: Buffer) {
  if (data.subarray(0, 5).toString() === "%PDF-") return "application/pdf";
  if (data.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))) return "image/png";
  if (data.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex"))) return "image/jpeg";
  return "";
}

export async function withUploadedFile<T>(req: Request, res: Response, save: (file: StoredUpload) => Promise<T>, includeDetails = false) {
  const receive = includeDetails ? receiveFileAndDetails : receiveFile;
  await new Promise<void>((resolve, reject) => {
    receive(req, res, error => {
      if (error) reject(Object.assign(new Error("أرفق ملفاً واحداً بحجم لا يتجاوز ٥ ميغابايت."), { status: 422, code: "ATTACHMENT_UPLOAD" }));
      else resolve();
    });
  });
  const file = req.file;
  check(file, "ATTACHMENT_REQUIRED", "اختر مستنداً.", 422);
  const type = mediaType(file.buffer);
  check(type && type === file.mimetype, "ATTACHMENT_TYPE", "نوع المستند غير مسموح.", 422);
  const filename = Buffer.from(file.originalname, "latin1").toString("utf8").replace(/[\u0000-\u001f\u007f/\\]/g, "").slice(0, 160) || "document";
  const storage = localStorage(config().uploads);
  const storageId = await storage.put(file.buffer);
  try {
    return await save({ storageId, filename, mediaType: type, bytes: file.size });
  } catch (error) {
    await storage.remove(storageId).catch(() => undefined);
    throw error;
  }
}

export async function saveAttachment(tx: Tx, kind: RecordKind, recordId: string, actorId: string, file: StoredUpload) {
  const row = await tx.attachment.create({
    data: { kind, recordId, actorId, ...file },
    select: { id: true, filename: true, mediaType: true, bytes: true },
  });
  await audit(tx, actorId, kind, recordId, "ATTACHMENT_ADDED", undefined, { attachmentId: row.id });
  return row;
}
