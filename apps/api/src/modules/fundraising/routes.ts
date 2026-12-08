import type { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { db, decimal, financialTransaction } from "../../db.js";
import { check, found } from "../../errors.js";
import { route } from "../../http.js";
import { accountingDate, amount, date, id, note, pageQuery, pageResult, pageSize, short, skip } from "../../validation.js";
import { audit } from "../audit/service.js";
import { financialAction } from "../finance/ledger.js";
import { financeReaders, financeRoles } from "../identity/security.js";
import { confirmReceipt, listReceipts, receiptDetail, receiptInput, saveReceipt } from "./service.js";

const tags = ["Fundraising"];
const readers = ["FUNDRAISER" as const, ...financeReaders];
const writers = ["FUNDRAISER" as const];
const donor = z.object({ name: short, phone: short.nullable().optional(), note: note.nullable().optional(), active: z.boolean().optional() });
const campaign = z.object({ name: short, purpose: note, active: z.boolean().optional() });

export function fundraisingRoutes(router: Router) {
  route(router, "get", "/donors", { tags, summary: "Search donors", roles: readers, query: pageQuery }, async ({ query }) => {
    const where: Prisma.DonorWhereInput = { name: { contains: query.search, mode: "insensitive" } };
    const [items, count] = await db.$transaction([
      db.donor.findMany({ where, skip: skip(query), take: pageSize, orderBy: [{ name: "asc" }, { id: "asc" }] }),
      db.donor.count({ where }),
    ]);
    return pageResult(items, count, query);
  });
  route(router, "post", "/donors", { tags, summary: "Create a donor", roles: writers, body: donor }, ({ body }) => db.donor.create({ data: body }));
  route(router, "patch", "/donors/:id", { tags, summary: "Update donor details or activity", roles: writers, body: donor }, ({ body, id: donorId }) =>
    db.donor.update({ where: { id: donorId }, data: body }));
  route(router, "get", "/campaigns", { tags, summary: "List campaigns", roles: readers }, () => db.campaign.findMany({ orderBy: { name: "asc" } }));
  route(router, "post", "/campaigns", { tags, summary: "Create a campaign", roles: writers, body: campaign }, ({ body }) => db.campaign.create({ data: body }));
  route(router, "patch", "/campaigns/:id", { tags, summary: "Update a campaign", roles: writers, body: campaign }, ({ body, id: campaignId }) =>
    db.campaign.update({ where: { id: campaignId }, data: body }));
  route(router, "get", "/pledges", { tags, summary: "List pledges with collected and outstanding amounts", roles: readers, query: pageQuery }, async ({ query }) => {
    const where: Prisma.PledgeWhereInput = query.search ? { OR: [
      { donor: { name: { contains: query.search, mode: "insensitive" } } },
      { campaign: { name: { contains: query.search, mode: "insensitive" } } },
    ] } : {};
    const [items, count] = await db.$transaction([
      db.pledge.findMany({ where, skip: skip(query), take: pageSize, orderBy: { number: "desc" }, include: { donor: { select: { name: true } }, campaign: { select: { name: true } } } }),
      db.pledge.count({ where }),
    ]);
    const collections = await db.receipt.groupBy({ by: ["pledgeId"], where: { pledgeId: { in: items.map(item => item.id) }, status: "CONFIRMED" }, _sum: { amount: true } });
    const totals = new Map(collections.map(row => [row.pledgeId, row._sum.amount]));
    return pageResult(items.map(item => {
      const collected = totals.get(item.id) ?? decimal(0);
      return { ...item, collected, outstanding: item.amount.minus(collected) };
    }), count, query);
  });
  route(router, "post", "/pledges", {
    tags, summary: "Create a pledge", roles: writers,
    body: z.object({ donorId: id.optional(), campaignId: id.optional(), amount, date, note: note.optional() }),
  }, ({ body }) => db.pledge.create({ data: { ...body, date: accountingDate(body.date) } }));

  route(router, "get", "/receipts", { tags, summary: "List accessible receipts", roles: readers, query: pageQuery }, ({ actor, query }) =>
    listReceipts(actor, query));
  route(router, "get", "/receipts/:id", { tags, summary: "Receipt detail, approved use and history", roles: readers }, ({ actor, id: receiptId }) =>
    receiptDetail(actor, receiptId));
  route(router, "post", "/receipts", { tags, summary: "Draft a collection receipt with allocations", roles: writers, body: receiptInput }, ({ actor, body }) =>
    financialTransaction(tx => saveReceipt(tx, actor, body)));
  route(router, "patch", "/receipts/:id", { tags, summary: "Revise a draft or returned receipt", roles: writers, body: receiptInput }, ({ actor, body, id: receiptId }) =>
    financialTransaction(tx => saveReceipt(tx, actor, body, receiptId)));
  route(router, "post", "/receipts/:id/submit", { tags, summary: "Submit receipt to Finance", roles: writers }, ({ actor, id: receiptId }) =>
    financialTransaction(async tx => {
      const current = found(await tx.receipt.findFirst({ where: { id: receiptId, creatorId: actor.id } }));
      check(current.status === "DRAFT" || current.status === "RETURNED", "RECEIPT_STATE", "يمكن تقديم التحصيل المعدّ أو المعاد فقط.");
      const updated = await tx.receipt.update({ where: { id: receiptId }, data: { status: "SUBMITTED" } });
      await audit(tx, actor.id, "RECEIPT", receiptId, "SUBMITTED");
      return updated;
    }));
  route(router, "post", "/receipts/:id/return", {
    tags, summary: "Return incomplete receipt with a reason", roles: financeRoles, body: z.object({ reason: note }),
  }, ({ actor, body, id: receiptId }) => financialTransaction(async tx => {
    const current = found(await tx.receipt.findUnique({ where: { id: receiptId } }));
    check(current.status === "SUBMITTED", "RECEIPT_STATE", "يمكن إعادة التحصيل المقدّم فقط.");
    const updated = await tx.receipt.update({ where: { id: receiptId }, data: { status: "RETURNED" } });
    await audit(tx, actor.id, "RECEIPT", receiptId, "RETURNED", body.reason);
    return updated;
  }));
  route(router, "post", "/receipts/:id/confirm", {
    tags, summary: "Confirm receipt and post a journal atomically", roles: financeRoles, idempotent: true,
  }, ({ actor, req, id: receiptId }) => financialAction(req, actor, "receipt.confirm:" + receiptId, req.body ?? {}, tx => confirmReceipt(tx, actor, receiptId)));
}
