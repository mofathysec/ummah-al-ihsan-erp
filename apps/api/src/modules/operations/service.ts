import { Prisma, ReviewState } from "@prisma/client";
import { z } from "zod";
import { db, decimal, total, type Tx } from "../../db.js";
import { check, found } from "../../errors.js";
import { amount, id, note, pageResult, pageSize, short, skip, type Page } from "../../validation.js";
import { actorView, audit, timeline } from "../audit/service.js";
import { approverScope, assignedApprovers } from "../approvals/service.js";
import { assertNoOpenPayment, consumed, fundBalances, fundingStatus, releaseUnused, reservationUse, unspent } from "../finance/funding.js";
import { journalSummary } from "../finance/ledger.js";
import { financeReaders, financeRoles, type Actor } from "../identity/security.js";

export const expenseInput = z.object({
  projectId: id, purpose: note, payee: short,
  lines: z.array(z.object({ description: short, amount })).min(1).max(50),
});
export const changeInput = z.object({
  action: z.enum(["SUBMIT", "RETURN", "APPROVE", "REJECT", "REOPEN", "CANCEL"]),
  reason: note.optional(),
}).refine(body => ["SUBMIT", "APPROVE"].includes(body.action) || Boolean(body.reason), { path: ["reason"] });
type ExpenseInput = z.infer<typeof expenseInput>;

export function expenseScope(actor: Actor): Prisma.ExpenseWhereInput {
  if (financeReaders.includes(actor.role)) return {};
  if (actor.role === "OPERATIONS") return { project: { memberships: { some: { userId: actor.id } } } };
  if (actor.role === "PROJECT_LEAD") return { project: { OR: [
    { memberships: { some: { userId: actor.id } } },
    { rules: { some: { userId: actor.id, active: true } } },
    { department: { rules: { some: { userId: actor.id, active: true } } } },
  ] } };
  return { id: "" };
}

function expenseNext(status: ReviewState, paidFull: boolean, reserved: boolean, open: boolean) {
  switch (status) {
    case "DRAFT": case "RETURNED": return "OPERATIONS";
    case "SUBMITTED": return "PROJECT_LEAD";
    case "APPROVED": return paidFull ? null : open ? "PAYMENT_REVIEW" : reserved ? "ACCOUNTANT_PAYMENT" : "ACCOUNTANT_FUNDING";
    default: return null;
  }
}

const expenseList = {
  project: { select: { id: true, name: true, departmentId: true, active: true, department: { select: { active: true } } } },
  creator: { select: actorView },
  reserves: { include: reservationUse },
  payments: { select: { status: true } },
} satisfies Prisma.ExpenseInclude;

function reviewStatus(row: Prisma.ExpenseGetPayload<{ include: typeof expenseList }>) {
  const status = fundingStatus(row.amount, row.reserves);
  const open = row.payments.some(payment => payment.status === "PENDING" || payment.status === "UNCERTAIN");
  return { ...status, nextRole: expenseNext(row.status, status.paymentStatus === "FULL", status.reserved.gt(0), open) };
}

export async function listExpenses(actor: Actor, query: Page) {
  const status = z.enum(ReviewState).safeParse(query.pending ? "SUBMITTED" : query.status);
  const number = Number(query.search);
  const pending: Prisma.ExpenseWhereInput = query.pending ? {
    OR: ["PROJECT_LEAD", "FINANCE_LEAD"].includes(actor.role) ? await approverScope(actor.id) : [],
    project: { active: true, department: { active: true } },
  } : {};
  const where: Prisma.ExpenseWhereInput = { AND: [expenseScope(actor), pending, {
    status: status.success ? status.data : undefined,
    ...(query.search && { OR: [
      { purpose: { contains: query.search, mode: "insensitive" } }, { payee: { contains: query.search, mode: "insensitive" } },
      ...(Number.isInteger(number) && number > 0 && number <= 2147483647 ? [{ number }] : []),
    ] }),
  }] };
  const [items, count] = await db.$transaction([
    db.expense.findMany({ where, orderBy: { number: "desc" }, skip: skip(query), take: pageSize, include: expenseList }),
    db.expense.count({ where }),
  ]);
  return pageResult(items.map(({ reserves, payments, ...row }) => ({
    ...row, ...reviewStatus({ ...row, reserves, payments }),
  })), count, query);
}

export async function expenseDetail(actor: Actor, expenseId: string) {
  const row = found(await db.expense.findFirst({
    where: { AND: [{ id: expenseId }, expenseScope(actor)] },
    include: {
      ...expenseList, lines: true,
      reserves: {
        include: {
          ...reservationUse,
          fund: { select: { name: true, restriction: true } },
          allocation: { select: { receipt: { select: { id: true, number: true } } } },
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      },
      payments: { include: { treasury: { select: { name: true } }, journal: { select: journalSummary() }, uses: true }, orderBy: { number: "asc" } },
    },
  }));
  const approvers = row.status === "SUBMITTED" && row.project.active && row.project.department.active
    ? await assignedApprovers(db, row.projectId, row.project.departmentId, row.amount, row.creatorId) : [];
  const canApprove = approvers.some(entry => entry.user.id === actor.id);
  const eligibleFunding = canApprove ? await db.$transaction(async tx => {
    const funds = await tx.fund.findMany({
      where: { active: true, OR: [{ restriction: null }, { projects: { some: { projectId: row.projectId } } }] },
      orderBy: { name: "asc" }, select: { id: true, name: true },
    });
    const values = new Map((await fundBalances(tx, funds.map(fund => fund.id))).map(item => [
      item.fundId, item.received.minus(item.paid).minus(item.reserved),
    ]));
    return funds.map(fund => ({ ...fund, available: values.get(fund.id) ?? decimal(0) }));
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead }) : undefined;
  const paymentEvents = await Promise.all(row.payments.map(async payment => ({ ...payment, ...await timeline("PAYMENT", payment.id) })));
  return {
    ...row, ...reviewStatus(row), ...await timeline("EXPENSE", expenseId),
    reserves: row.reserves.map(({ allocation, allocationId, uses, ...reservation }) => ({
      ...reservation, paid: consumed({ ...reservation, allocationId, uses }), unused: unspent({ ...reservation, allocationId, uses }),
      specificallyAssigned: Boolean(allocationId),
      ...(financeReaders.includes(actor.role) && allocation ? { allocationId, receipt: allocation.receipt } : {}),
    })),
    payments: paymentEvents,
    approvers: [...new Map(approvers.map(entry => [entry.user.id, entry.user])).values()],
    canApprove, eligibleFunding,
  };
}

export async function saveExpense(tx: Tx, actor: Actor, input: ExpenseInput, expenseId?: string, seed?: { id: string; createdAt: Date }) {
  const project = await tx.project.findFirst({
    where: { id: input.projectId, active: true, department: { active: true }, memberships: { some: { userId: actor.id } } },
  });
  check(project, "PROJECT_SCOPE", "اختر مشروعاً نشطاً ضمن نطاق عملك.", 403);
  const { lines, ...fields } = input;
  const requested = total(lines, row => decimal(row.amount));
  check(requested.lt("100000000000000"), "TOTAL_LIMIT", "المبلغ الإجمالي خارج النطاق.", 422);
  const data = { ...fields, amount: requested, lines: { create: lines } };
  if (!expenseId) {
    const row = await tx.expense.create({ data: { ...data, ...seed, creatorId: actor.id } });
    await audit(tx, actor.id, "EXPENSE", row.id, "CREATED");
    return row;
  }
  const current = found(await tx.expense.findFirst({ where: { AND: [{ id: expenseId, creatorId: actor.id }, expenseScope(actor)] } }));
  check(current.status === "DRAFT" || current.status === "RETURNED", "EXPENSE_LOCKED", "اطلب إعادة الاعتماد قبل تعديل هذا الطلب.");
  await tx.expenseLine.deleteMany({ where: { expenseId } });
  const row = await tx.expense.update({ where: { id: expenseId }, data });
  await audit(tx, actor.id, "EXPENSE", expenseId, "UPDATED", undefined, { previousAmount: current.amount.toFixed(2), amount: row.amount.toFixed(2) });
  return row;
}

export async function changeExpense(tx: Tx, actor: Actor, expenseId: string, input: z.infer<typeof changeInput>) {
  const { action, reason } = input;
  const row = found(await tx.expense.findFirst({
    where: { AND: [{ id: expenseId }, expenseScope(actor)] },
    include: { project: { include: { department: true } }, reserves: { include: reservationUse } },
  }));
  let status: ReviewState;
  switch (action) {
    case "SUBMIT": {
      check(row.creatorId === actor.id && actor.role === "OPERATIONS", "REQUEST_OWNER", "يقدّم الطلب صاحبه فقط.", 403);
      check(row.status === "DRAFT" || row.status === "RETURNED", "EXPENSE_STATE", "الطلب غير قابل للتقديم.");
      check(row.project.active && row.project.department.active, "PROJECT_INACTIVE", "المشروع أو الإدارة غير نشط.");
      check((await assignedApprovers(tx, row.projectId, row.project.departmentId, row.amount, row.creatorId)).length,
        "NO_APPROVER", "لا يوجد معتمد نشط ضمن نطاق المشروع وحد المبلغ.");
      status = "SUBMITTED";
      break;
    }
    case "RETURN": case "APPROVE": case "REJECT": {
      check(row.creatorId !== actor.id, "SELF_APPROVAL", "لا يمكنك مراجعة طلبك الشخصي.", 403);
      check(row.status === "SUBMITTED", "EXPENSE_STATE", "يمكن مراجعة الطلب المقدّم فقط.");
      check(row.project.active && row.project.department.active, "PROJECT_INACTIVE", "المشروع أو الإدارة غير نشط.");
      const approvers = await assignedApprovers(tx, row.projectId, row.project.departmentId, row.amount, row.creatorId);
      check(approvers.some(entry => entry.user.id === actor.id), "APPROVAL_SCOPE", "خارج نطاق الاعتماد أو حد المبلغ.", 403);
      status = action === "APPROVE" ? "APPROVED" : action === "REJECT" ? "REJECTED" : "RETURNED";
      break;
    }
    case "REOPEN": {
      check(financeRoles.includes(actor.role) || row.creatorId === actor.id, "REQUEST_OWNER", "لا توجد صلاحية لتعديل الاعتماد.", 403);
      check(row.status === "APPROVED" && total(row.reserves, consumed).isZero(), "ALREADY_PAID", "إعادة اعتماد الطلب متاحة قبل الدفع.");
      await assertNoOpenPayment(tx, expenseId);
      await releaseUnused(tx, expenseId);
      status = "RETURNED";
      break;
    }
    case "CANCEL": {
      check(financeRoles.includes(actor.role) || (row.creatorId === actor.id && row.status !== "APPROVED"),
        "CANCELLATION_SCOPE", "إلغاء الطلب المعتمد من صلاحية المالية.", 403);
      check(!(["CANCELLED", "REJECTED"] as ReviewState[]).includes(row.status) && total(row.reserves, consumed).lt(row.amount), "EXPENSE_STATE", "لا يمكن إلغاء هذا الطلب.");
      await assertNoOpenPayment(tx, expenseId);
      await releaseUnused(tx, expenseId);
      status = "CANCELLED";
      break;
    }
  }
  const updated = await tx.expense.update({ where: { id: expenseId }, data: { status } });
  await audit(tx, actor.id, "EXPENSE", expenseId, status, reason, { action, previous: row.status });
  return updated;
}
