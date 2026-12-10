import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { db, type Tx } from "../../db.js";
import { check, found } from "../../errors.js";
import { accountingDate, date, id, note, short } from "../../validation.js";
import { audit, timeline } from "../audit/service.js";
import type { Actor } from "../identity/security.js";

export const employeeInput = z.object({
  name: short, title: short, email: z.email().nullable().optional(), phone: short.nullable().optional(),
  departmentId: id, managerId: id.nullable().optional(), userId: id.nullable().optional(), active: z.boolean().optional(),
});
export const leaveInput = z.object({ start: date, end: date, reason: note }).refine(body => body.start <= body.end, { path: ["end"] });
export const leaveTransition = z.object({
  action: z.enum(["SUBMIT", "APPROVE", "RETURN", "REJECT", "CANCEL"]),
  reason: note.optional(),
}).refine(body => ["SUBMIT", "APPROVE"].includes(body.action) || Boolean(body.reason), { path: ["reason"] });

export const employeeSummary = {
  id: true, number: true, name: true, title: true, active: true, hiredAt: true, departmentId: true, managerId: true, userId: true,
  department: { select: { name: true } }, manager: { select: { name: true } },
} satisfies Prisma.EmployeeSelect;

export const employeeScope = (actor: Actor): Prisma.EmployeeWhereInput => actor.role === "HR" ? {} :
  ["AUDITOR", "DIRECTOR", "SYSADMIN"].includes(actor.role) ? { id: "" } : {
  OR: [{ userId: actor.id }, { manager: { userId: actor.id, active: true } }],
};
export const leaveScope = (actor: Actor): Prisma.LeaveRequestWhereInput => ({ employee: employeeScope(actor) });

export async function saveEmployee(tx: Tx, actor: Actor, body: z.infer<typeof employeeInput>, employeeId?: string) {
  // HR changes are serialized separately so manager graph edits cannot race into a cycle.
  await tx.$queryRaw`SELECT 1::int FROM pg_advisory_xact_lock(20261208, 2)`;
  const current = employeeId ? found(await tx.employee.findUnique({ where: { id: employeeId } })) : null;
  let manager = body.managerId === undefined ? current?.managerId : body.managerId;
  const seen = new Set(employeeId ? [employeeId] : []);
  while (manager) {
    check(!seen.has(manager), "MANAGER_CYCLE", "تأكد من عدم وجود دورة في التسلسل الإداري.", 422);
    seen.add(manager);
    manager = found(await tx.employee.findUnique({ where: { id: manager }, select: { managerId: true } })).managerId;
  }
  const employee = employeeId
    ? await tx.employee.update({ where: { id: employeeId }, data: body })
    : await tx.employee.create({ data: body });
  if (current?.userId && (current.userId !== employee.userId || !employee.active)) {
    await tx.session.deleteMany({ where: { userId: current.userId } });
  }
  await audit(tx, actor.id, "EMPLOYEE", employee.id, employeeId ? "UPDATED" : "CREATED");
  return employee;
}

export async function readEmployee(actor: Actor, employeeId: string) {
  const employee = found(await db.employee.findFirst({
    where: { AND: [{ id: employeeId }, employeeScope(actor)] },
    select: actor.role === "HR" ? { ...employeeSummary, email: true, phone: true } : employeeSummary,
  }));
  const privateAccess = actor.role === "HR" || employee.userId === actor.id;
  if (!privateAccess) return { ...employee, events: [], attachments: [] };
  const ownDetails = actor.role === "HR" ? {} : await db.employee.findUnique({ where: { id: employeeId }, select: { email: true, phone: true } });
  return { ...employee, ...ownDetails, ...await timeline("EMPLOYEE", employeeId) };
}

export async function saveLeave(tx: Tx, actor: Actor, body: z.infer<typeof leaveInput>, leaveId?: string) {
  await tx.$queryRaw`SELECT 1::int FROM pg_advisory_xact_lock(20261208, 2)`;
  const employee = found(await tx.employee.findFirst({ where: { userId: actor.id, active: true } }));
  const data = { start: accountingDate(body.start), end: accountingDate(body.end), reason: body.reason };
  if (leaveId) {
    const current = found(await tx.leaveRequest.findFirst({ where: { id: leaveId, employeeId: employee.id } }));
    check(current.status === "DRAFT" || current.status === "RETURNED", "LEAVE_STATE", "الطلب غير قابل للتعديل.");
    const updated = await tx.leaveRequest.update({ where: { id: leaveId }, data });
    await audit(tx, actor.id, "LEAVE", leaveId, "UPDATED");
    return updated;
  }
  const row = await tx.leaveRequest.create({ data: { ...data, employeeId: employee.id } });
  await audit(tx, actor.id, "LEAVE", row.id, "CREATED");
  return row;
}

export async function reviewLeave(tx: Tx, actor: Actor, leaveId: string, input: z.infer<typeof leaveTransition>) {
  await tx.$queryRaw`SELECT 1::int FROM pg_advisory_xact_lock(20261208, 2)`;
  const row = found(await tx.leaveRequest.findFirst({
    where: { AND: [{ id: leaveId }, leaveScope(actor)] },
    include: { employee: { include: { manager: { include: { user: { select: { active: true } } } } } } },
  }));
  const own = row.employee.userId === actor.id;
  const manager = row.employee.manager;
  check(row.employee.active, "EMPLOYEE_INACTIVE", "الموظف غير نشط.");
  let status: Prisma.LeaveRequestUpdateInput["status"];
  switch (input.action) {
    case "SUBMIT": {
      check(own, "LEAVE_OWNER", "يقدم الطلب صاحبه فقط.", 403);
      check(row.status === "DRAFT" || row.status === "RETURNED", "LEAVE_STATE", "يمكن تقديم الطلب المعدّ أو المعاد فقط.");
      check(manager?.active && manager.user?.active, "NO_MANAGER", "اطلب تعيين مدير نشط لديه حساب.");
      status = "SUBMITTED";
      break;
    }
    case "CANCEL": {
      check(own && ["DRAFT", "RETURNED", "SUBMITTED"].includes(row.status), "LEAVE_STATE", "لا يمكن إلغاء هذا الطلب.");
      status = "CANCELLED";
      break;
    }
    default: {
      check(!own && manager?.active && manager.userId === actor.id, "MANAGER_REQUIRED", "مراجعة الطلب من صلاحية المدير المباشر.", 403);
      check(row.status === "SUBMITTED", "LEAVE_STATE", "يمكن مراجعة الطلب المقدّم فقط.");
      status = input.action === "APPROVE" ? "APPROVED" : input.action === "RETURN" ? "RETURNED" : "REJECTED";
    }
  }
  const changed = await tx.leaveRequest.update({ where: { id: leaveId }, data: { status } });
  await audit(tx, actor.id, "LEAVE", leaveId, changed.status, input.reason);
  return changed;
}

export async function readLeave(actor: Actor, leaveId: string) {
  const row = found(await db.leaveRequest.findFirst({
    where: { AND: [{ id: leaveId }, leaveScope(actor)] },
    include: { employee: { select: { id: true, name: true, userId: true, manager: { select: { name: true, userId: true, active: true } } } } },
  }));
  return {
    ...row, canReview: row.employee.manager?.active && row.employee.manager.userId === actor.id && row.employee.userId !== actor.id,
    nextRole: nextLeaveRole(row.status),
    ...await timeline("LEAVE", leaveId),
  };
}

export function nextLeaveRole(status: string) {
  if (status === "SUBMITTED") return "DIRECT_MANAGER";
  return status === "DRAFT" || status === "RETURNED" ? "EMPLOYEE" : null;
}
