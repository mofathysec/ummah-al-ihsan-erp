import type { Router } from "express";
import { z } from "zod";
import { DonorKind, Prisma } from "@prisma/client";
import { db, decimal, financialTransaction, total } from "../../db.js";
import { check, found } from "../../errors.js";
import { route } from "../../http.js";
import { accountingDate, amount, date, id, note, recordNumber, pageQuery, pageResult, pageSize, short, skip } from "../../validation.js";
import { financialAction } from "../finance/ledger.js";
import { financeReaders, financeRoles } from "../identity/security.js";
import { confirmReceipt, listReceipts, receiptDetail, receiptInput, receiptScope, returnReceipt, saveReceipt, submitReceipt } from "./service.js";

const tags = ["Fundraising"];
const readers = ["FUNDRAISER" as const, ...financeReaders];
const writers = ["FUNDRAISER" as const];
const donor = z.object({ kind: z.enum(DonorKind).optional(), name: short, phone: short.nullable().optional(), note: note.nullable().optional(), active: z.boolean().optional() });
const campaign = z.object({ name: short, purpose: note, active: z.boolean().optional() });

export function fundraisingRoutes(router: Router) {
  route(router, "get", "/donors", {
    tags, summary: "Search donors by name or number", roles: readers,
    query: pageQuery.extend({ kind: z.enum(DonorKind).optional(), active: z.enum(["yes", "no"]).optional() }),
  }, async ({ query }) => {
    const number = recordNumber(query.search, "D");
    const where: Prisma.DonorWhereInput = {
      kind: query.kind, active: query.active === undefined ? undefined : query.active === "yes",
      ...(query.search && { OR: [
        { name: { contains: query.search, mode: "insensitive" } },
        ...(number ? [{ number }] : []),
      ] }),
    };
    const [items, count] = await db.$transaction([
      db.donor.findMany({ where, skip: skip(query), take: pageSize, orderBy: [{ name: "asc" }, { number: "asc" }] }),
      db.donor.count({ where }),
    ]);
    return pageResult(items, count, query);
  });
  route(router, "get", "/donors/:id", {
    tags, summary: "Donor history and totals from accessible receipts", roles: readers, query: pageQuery.pick({ page: true }),
  }, ({ actor, id, query }) => db.$transaction(async tx => {
    const donor = found(await tx.donor.findUnique({ where: { id } }));
    const where = { AND: [receiptScope(actor), { donorId: id }] };
    const confirmed = { AND: [where, { status: "CONFIRMED" as const }] };
    const [items, count, collection, pledges, collected, links] = await Promise.all([
      tx.receipt.findMany({ where, skip: skip(query), take: pageSize, orderBy: [{ date: "desc" }, { number: "desc" }],
        select: { id: true, number: true, date: true, status: true, amount: true } }),
      tx.receipt.count({ where }),
      tx.receipt.aggregate({ where: confirmed, _sum: { amount: true }, _max: { date: true } }),
      tx.pledge.findMany({ where: { donorId: id }, select: { id: true, amount: true } }),
      tx.receipt.groupBy({ by: ["pledgeId"], where: { AND: [confirmed, { pledgeId: { not: null } }] }, _sum: { amount: true } }),
      tx.fundProject.findMany({
        where: { fund: { restriction: { not: null }, allocations: { some: { receipt: confirmed } } } },
        select: { fundId: true, project: { select: { id: true, name: true } } },
      }),
    ]);
    const mappings = await tx.fundProject.groupBy({ by: ["fundId"], where: { fundId: { in: links.map(row => row.fundId) } }, _count: { _all: true } });
    const dedicated = new Set(mappings.filter(row => row._count._all === 1).map(row => row.fundId));
    const byPledge = new Map(collected.map(row => [row.pledgeId, row._sum.amount]));
    return {
      donor, ...pageResult(items, count, query), confirmed: collection._sum.amount ?? decimal(0), lastReceipt: collection._max.date,
      outstanding: total(pledges, pledge => pledge.amount.minus(byPledge.get(pledge.id) ?? 0)),
      projects: [...new Map(links.filter(row => dedicated.has(row.fundId)).map(row => [row.project.id, row.project])).values()],
    };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead }));
  route(router, "post", "/donors", { tags, summary: "Create a donor", roles: writers, body: donor }, ({ body }) => db.donor.create({ data: body }));
  route(router, "patch", "/donors/:id", { tags, summary: "Update donor details or activity", roles: writers, body: donor }, ({ body, id: donorId }) =>
    db.donor.update({ where: { id: donorId }, data: body }));
  route(router, "get", "/campaigns", { tags, summary: "List campaigns", roles: readers }, () => db.campaign.findMany({ orderBy: { name: "asc" } }));
  route(router, "post", "/campaigns", { tags, summary: "Create a campaign", roles: writers, body: campaign }, ({ body }) => db.campaign.create({ data: body }));
  route(router, "patch", "/campaigns/:id", { tags, summary: "Update a campaign", roles: writers, body: campaign }, ({ body, id: campaignId }) =>
    db.campaign.update({ where: { id: campaignId }, data: body }));
  route(router, "get", "/pledges", { tags, summary: "List pledges with collected and outstanding amounts", roles: readers, query: pageQuery }, async ({ actor, query }) => {
    const where: Prisma.PledgeWhereInput = query.search ? { OR: [
      { donor: { name: { contains: query.search, mode: "insensitive" } } },
      { campaign: { name: { contains: query.search, mode: "insensitive" } } },
    ] } : {};
    const [items, count] = await db.$transaction([
      db.pledge.findMany({ where, skip: skip(query), take: pageSize, orderBy: { number: "desc" }, include: { donor: { select: { name: true } }, campaign: { select: { name: true } }, project: { select: { name: true } } } }),
      db.pledge.count({ where }),
    ]);
    const collections = await db.receipt.groupBy({ by: ["pledgeId"], where: { AND: [receiptScope(actor), { pledgeId: { in: items.map(item => item.id) }, status: "CONFIRMED" }] }, _sum: { amount: true } });
    const totals = new Map(collections.map(row => [row.pledgeId, row._sum.amount]));
    return pageResult(items.map(item => {
      const collected = totals.get(item.id) ?? decimal(0);
      return { ...item, collected, outstanding: item.amount.minus(collected) };
    }), count, query);
  });
  route(router, "post", "/pledges", {
    tags, summary: "Create a pledge", roles: writers,
    body: z.object({ donorId: id.optional(), campaignId: id.optional(), amount, date, note: note.optional(), monthly: z.boolean().optional(), projectId: id.optional() }),
  }, async ({ body }) => {
    if (body.projectId) check(await db.project.count({ where: { id: body.projectId, active: true, draft: false } }), "PLEDGE_PROJECT", "اختر مشروعًا نشطًا.", 422);
    return db.pledge.create({ data: { ...body, date: accountingDate(body.date) } });
  });

  route(router, "get", "/fundraising-projects", { tags, summary: "Active project references for collection allocation and pledges", roles: readers,
    respond: z.array(z.object({ id, name: short })) }, () =>
    db.project.findMany({ where: { active: true, draft: false }, select: { id: true, name: true }, orderBy: { name: "asc" } }));

  route(router, "get", "/receipts", { tags, summary: "List accessible receipts", roles: readers, query: pageQuery.extend({ fundId: id.optional(), anonymous: z.literal("1").optional(), from: date.optional(), to: date.optional() }) }, ({ actor, query }) =>
    listReceipts(actor, query));
  route(router, "get", "/receipts/:id", { tags, summary: "Receipt detail, approved use and history", roles: readers }, ({ actor, id: receiptId }) =>
    receiptDetail(actor, receiptId));
  route(router, "post", "/receipts", { tags, summary: "Draft a collection receipt with allocations", roles: writers, body: receiptInput }, ({ actor, body }) =>
    financialTransaction(tx => saveReceipt(tx, actor, body)));
  route(router, "patch", "/receipts/:id", { tags, summary: "Revise a draft or returned receipt", roles: writers, body: receiptInput }, ({ actor, body, id: receiptId }) =>
    financialTransaction(tx => saveReceipt(tx, actor, body, receiptId)));
  route(router, "post", "/receipts/:id/submit", { tags, summary: "Submit receipt to Finance", roles: writers }, ({ actor, id: receiptId }) =>
    financialTransaction(tx => submitReceipt(tx, actor, receiptId)));
  route(router, "post", "/receipts/:id/return", {
    tags, summary: "Return incomplete receipt with a reason", roles: financeRoles, body: z.object({ reason: note }),
  }, ({ actor, body, id: receiptId }) => financialTransaction(tx => returnReceipt(tx, actor, receiptId, body.reason)));
  route(router, "post", "/receipts/:id/confirm", {
    tags, summary: "Confirm receipt and post a journal atomically", roles: financeRoles, idempotent: true,
  }, ({ actor, req, id: receiptId }) => financialAction(req, actor, "receipt.confirm:" + receiptId, req.body ?? {}, tx => confirmReceipt(tx, actor, receiptId)));
}
