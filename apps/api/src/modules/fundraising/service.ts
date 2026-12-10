import { Method, Prisma, ReceiptState } from "@prisma/client";
import { z } from "zod";
import { db, decimal, total, type Tx } from "../../db.js";
import { check, found } from "../../errors.js";
import { accountingDate, amount, date, id, note, pageResult, pageSize, short, skip, recordNumber, type Page } from "../../validation.js";
import { actorView, audit, timeline } from "../audit/service.js";
import { journalSummary, postJournal, postingAccount } from "../finance/ledger.js";
import { financeReaders, type Actor } from "../identity/security.js";
import { compatibleMethod } from "../organization/routes.js";

export const receiptInput = z.object({
  date, amount, method: z.enum(Method), treasuryId: id, reference: short,
  instruction: note.optional(), donorId: id.optional(), campaignId: id.optional(), pledgeId: id.optional(),
  allocations: z.array(z.object({ fundId: id, amount, pooled: z.boolean(), projectId: id.optional() })).min(1).max(30),
});
type ReceiptInput = z.infer<typeof receiptInput>;

export const receiptScope = (actor: Actor): Prisma.ReceiptWhereInput =>
  financeReaders.includes(actor.role) ? {} : actor.role === "FUNDRAISER" ? { creatorId: actor.id } : { id: "" };

const receiptList = {
  treasury: { select: { name: true, kind: true } },
  donor: { select: { name: true } },
  campaign: { select: { name: true, purpose: true } },
  creator: { select: actorView },
} satisfies Prisma.ReceiptInclude;

function nextReceipt(status: ReceiptState) {
  return { DRAFT: "FUNDRAISER", RETURNED: "FUNDRAISER", SUBMITTED: "ACCOUNTANT", CONFIRMED: null, REVERSED: null }[status];
}

export async function listReceipts(actor: Actor, query: Page & { fundId?: string; anonymous?: string; from?: string; to?: string }) {
  const status = z.enum(ReceiptState).safeParse(query.pending ? "SUBMITTED" : query.status);
  const number = recordNumber(query.search, "R");
  const where: Prisma.ReceiptWhereInput = {
    ...receiptScope(actor),
    donorId: query.anonymous ? null : undefined,
    date: query.from || query.to ? { gte: query.from ? accountingDate(query.from) : undefined, lte: query.to ? accountingDate(query.to) : undefined } : undefined,
    status: status.success ? status.data : undefined,
    allocations: query.fundId ? { some: { fundId: query.fundId } } : undefined,
    ...(query.search && { OR: [
      { reference: { contains: query.search, mode: "insensitive" } },
      { donor: { name: { contains: query.search, mode: "insensitive" } } },
      ...(number ? [{ number }] : []),
    ] }),
  };
  const [items, count] = await db.$transaction([
    db.receipt.findMany({ where, skip: skip(query), take: pageSize, orderBy: { number: "desc" }, include: { ...receiptList, allocations: { select: { fund: { select: { name: true } } } } } }),
    db.receipt.count({ where }),
  ]);
  return pageResult(items.map(({ allocations, ...row }) => ({
    ...row, fundNames: [...new Set(allocations.map(item => item.fund.name))], nextRole: nextReceipt(row.status),
  })), count, query);
}

export async function receiptDetail(actor: Actor, receiptId: string) {
  const receipt = found(await db.receipt.findFirst({
    where: { AND: [{ id: receiptId }, receiptScope(actor)] },
    include: {
      ...receiptList, pledge: { select: { id: true, number: true } }, journal: { select: journalSummary() },
      allocations: { include: { fund: true, project: { select: actorView } } },
    },
  }));
  const uses = financeReaders.includes(actor.role) ? await db.reservation.findMany({
    where: { allocation: { receiptId } },
    include: {
      expense: { select: { id: true, number: true, purpose: true, status: true } },
      uses: { include: { payment: { select: { id: true, reference: true, number: true, status: true } } } },
    },
    orderBy: { createdAt: "asc" },
  }) : [];
  return { ...receipt, uses, nextRole: nextReceipt(receipt.status), ...await timeline("RECEIPT", receiptId) };
}

function ensureSplit(amount: string, allocations: { amount: string; fundId: string; pooled: boolean; projectId?: string | null }[]) {
  check(total(allocations, row => decimal(row.amount)).eq(amount), "RECEIPT_SPLIT", "مجموع التوزيعات يجب أن يساوي مبلغ التحصيل.", 422);
  check(new Set(allocations.map(row => [row.fundId, row.pooled, row.projectId].join(":"))).size === allocations.length,
    "REPEATED_FUND", "اجمع التوزيعات المكررة للصندوق وطريقة التخصيص.", 422);
}

export async function saveReceipt(tx: Tx, actor: Actor, input: ReceiptInput, receiptId?: string, seed?: { id: string; createdAt: Date }) {
  ensureSplit(input.amount, input.allocations);
  const treasury = await tx.treasury.findUnique({ where: { id: input.treasuryId } });
  check(treasury?.active, "INVALID_TREASURY", "اختر خزينة نشطة.", 422);
  compatibleMethod(input.method, treasury.kind);
  const distinctFunds = [...new Set(input.allocations.map(row => row.fundId))];
  check(await tx.fund.count({ where: { id: { in: distinctFunds }, active: true } }) === distinctFunds.length,
    "INVALID_FUND", "اختر صناديق نشطة.", 422);
  if (input.pledgeId) {
    const pledge = found(await tx.pledge.findUnique({ where: { id: input.pledgeId } }));
    check(pledge.donorId === (input.donorId ?? null) && pledge.campaignId === (input.campaignId ?? null),
      "PLEDGE_SCOPE", "طابق المتبرع والحملة مع بيانات التعهد.", 422);
    await checkProjectAllocations(tx, input.allocations, pledge.projectId);
  }
  else await checkProjectAllocations(tx, input.allocations);
  const { allocations, date: received, ...fields } = input;
  const data = {
    ...fields, date: accountingDate(received), donorId: input.donorId ?? null, campaignId: input.campaignId ?? null,
    pledgeId: input.pledgeId ?? null, instruction: input.instruction ?? null,
  };
  if (!receiptId) {
    const created = await tx.receipt.create({ data: { ...data, ...seed, creatorId: actor.id, allocations: { create: allocations } } });
    await audit(tx, actor.id, "RECEIPT", created.id, "CREATED");
    return created;
  }
  const current = found(await tx.receipt.findFirst({ where: { id: receiptId, creatorId: actor.id } }));
  check(current.status === "DRAFT" || current.status === "RETURNED", "RECEIPT_LOCKED", "التحصيل متاح للقراءة فقط في هذه الحالة.");
  await tx.receiptAllocation.deleteMany({ where: { receiptId } });
  const updated = await tx.receipt.update({ where: { id: receiptId }, data: { ...data, allocations: { create: allocations } } });
  await audit(tx, actor.id, "RECEIPT", receiptId, "UPDATED", undefined, { previousInstruction: current.instruction, instruction: updated.instruction });
  return updated;
}

export async function submitReceipt(tx: Tx, actor: Actor, receiptId: string) {
  const current = found(await tx.receipt.findFirst({ where: { id: receiptId, creatorId: actor.id } }));
  check(current.status === "DRAFT" || current.status === "RETURNED", "RECEIPT_STATE", "يمكن تقديم التحصيل المعدّ أو المعاد فقط.");
  const updated = await tx.receipt.update({ where: { id: receiptId }, data: { status: "SUBMITTED" } });
  await audit(tx, actor.id, "RECEIPT", receiptId, "SUBMITTED");
  return updated;
}

export async function returnReceipt(tx: Tx, actor: Actor, receiptId: string, reason: string) {
  const current = found(await tx.receipt.findUnique({ where: { id: receiptId } }));
  check(current.status === "SUBMITTED", "RECEIPT_STATE", "يمكن إعادة التحصيل المقدّم فقط.");
  const updated = await tx.receipt.update({ where: { id: receiptId }, data: { status: "RETURNED" } });
  await audit(tx, actor.id, "RECEIPT", receiptId, "RETURNED", reason);
  return updated;
}

async function checkProjectAllocations(tx: Tx, allocations: { fundId: string; projectId?: string | null; pooled: boolean }[], pledgeProject?: string | null) {
  if (!pledgeProject && !allocations.some(row => row.projectId)) return;
  const funds = await tx.fund.findMany({
    where: { id: { in: allocations.map(row => row.fundId) } }, select: { id: true, restriction: true, projects: { select: { projectId: true } } },
  });
  const projects = await tx.project.findMany({
    where: { id: { in: allocations.flatMap(row => row.projectId ? [row.projectId] : []) }, active: true, draft: false },
    select: { id: true },
  });
  for (const row of allocations) {
    const fund = found(funds.find(fund => fund.id === row.fundId));
    if (row.projectId) check(!row.pooled && projects.some(project => project.id === row.projectId) &&
      (!fund.restriction || fund.projects.some(project => project.projectId === row.projectId)),
      "ALLOCATION_PROJECT", "اختر مشروعًا نشطًا يسمح به الصندوق واستخدم التخصيص المباشر.", 422);
    if (pledgeProject) check((row.projectId ?? (fund.restriction && fund.projects.length === 1 ? fund.projects[0]?.projectId : null)) === pledgeProject,
      "PLEDGE_PROJECT", "خصص التوزيع للمشروع المرتبط بالتعهد.", 422);
  }
}

export async function confirmReceipt(tx: Tx, actor: Actor, receiptId: string) {
  const receipt = found(await tx.receipt.findUnique({ where: { id: receiptId }, include: { treasury: true, allocations: { include: { fund: true, project: { select: actorView } } } } }));
  check(receipt.status === "SUBMITTED", "RECEIPT_STATE", "يمكن تأكيد التحصيل المقدّم فقط.");
  check(receipt.treasury.active && receipt.allocations.every(row => row.fund.active), "RECEIPT_INACTIVE", "راجع حالة الخزينة والصناديق.");
  ensureSplit(receipt.amount.toFixed(2), receipt.allocations.map(row => ({ ...row, amount: row.amount.toFixed(2) })));
  if (receipt.pledgeId) {
    const pledge = found(await tx.pledge.findUnique({ where: { id: receipt.pledgeId } }));
    await checkProjectAllocations(tx, receipt.allocations, pledge.projectId);
    const collected = await tx.receipt.aggregate({ where: { pledgeId: pledge.id, status: "CONFIRMED" }, _sum: { amount: true } });
    check((collected._sum.amount ?? decimal(0)).plus(receipt.amount).lte(pledge.amount), "PLEDGE_LIMIT", "التحصيل يتجاوز الرصيد المتبقي للتعهد.");
  }
  else await checkProjectAllocations(tx, receipt.allocations);
  const income = await postingAccount(tx, "4010");
  const journal = await postJournal(tx, actor.id, receipt.date, { kind: "RECEIPT", receiptId }, [
    { accountId: receipt.treasury.accountId, treasuryId: receipt.treasuryId, debit: receipt.amount },
    { accountId: income.id, credit: receipt.amount },
  ]);
  await tx.receipt.update({ where: { id: receiptId }, data: { status: "CONFIRMED" } });
  await audit(tx, actor.id, "RECEIPT", receiptId, "CONFIRMED", undefined, { journalId: journal.id });
  return { id: receiptId, number: receipt.number, status: "CONFIRMED", journalId: journal.id };
}
