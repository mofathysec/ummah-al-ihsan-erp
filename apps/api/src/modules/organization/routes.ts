import type { Router } from "express";
import { Method, TreasuryKind, type Role } from "@prisma/client";
import { z } from "zod";
import { db, financialTransaction } from "../../db.js";
import { check, found } from "../../errors.js";
import { route } from "../../http.js";
import { id, note, short } from "../../validation.js";
import { audit } from "../audit/service.js";
import { financeReaders } from "../identity/security.js";

const tags = ["Organization"];
const admins: Role[] = ["SYSADMIN"];
const organizationRoles: Role[] = ["SYSADMIN", "HR", "OPERATIONS", "PROJECT_LEAD", ...financeReaders];
const project = z.object({ name: short, purpose: note, departmentId: id, active: z.boolean().optional() });
const department = z.object({ name: short, active: z.boolean().optional() });
const treasury = z.object({ name: short, kind: z.enum(TreasuryKind), active: z.boolean().optional() });
const fund = z.object({ name: short, restriction: note.nullable(), projectIds: z.array(id).max(100), active: z.boolean().optional() });

export function compatibleMethod(method: Method, kind: TreasuryKind) {
  check((method === "CASH") === (kind === "CASH"), "TREASURY_METHOD", "طريقة الدفع غير متوافقة مع الخزينة.", 422);
}

export function organizationRoutes(router: Router) {
  route(router, "get", "/organization-tree", { tags, summary: "Official organization structure", roles: ["SYSADMIN", "HR", "DIRECTOR", "CASE_MANAGER", "OPERATIONS"] }, async ({ actor }) => {
    const units = await db.organizationUnit.findMany({ orderBy: { name: "asc" }, include: { program: {
      select: { fields: { select: { id: true, name: true }, orderBy: { name: "asc" } } },
    } } });
    const assignments = actor.role === "SYSADMIN" || actor.role === "HR" ? await db.user.findMany({
      select: { id: true, name: true, username: true, role: true, organizationUnitId: true, employee: { select: { department: { select: { organizationUnitId: true } } } } },
      orderBy: { name: "asc" },
    }) : [];
    return { units, assignments: assignments.map(({ employee, organizationUnitId, ...user }) => ({
      ...user, unitId: organizationUnitId ?? employee?.department.organizationUnitId ?? null,
    })) };
  });
  route(router, "patch", "/staff-units/:id", { tags, summary: "Assign the administrative reporting unit", roles: admins,
    body: z.object({ unitId: short.nullable() }),
  }, ({ actor, body, id: userId }) => db.$transaction(async tx => {
    if (body.unitId) found(await tx.organizationUnit.findUnique({ where: { id: body.unitId } }));
    await tx.user.update({ where: { id: userId }, data: { organizationUnitId: body.unitId } });
    await audit(tx, actor.id, "USER", userId, "USER_ORGANIZATION_UNIT_UPDATED", undefined, body);
    return { ok: true };
  }));
  route(router, "get", "/case-project-leads", { tags, summary: "List eligible operational project delegates", roles: admins }, () =>
    db.user.findMany({ where: { role: "PROJECT_LEAD", active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }));
  route(router, "patch", "/project-classification/:id", { tags, summary: "Review operational field and project delegate", roles: admins,
    body: z.object({ fieldId: short.nullable(), caseLeadId: id.nullable().optional() }),
  }, ({ actor, body, id: projectId }) => db.$transaction(async tx => {
    if (body.fieldId) found(await tx.programField.findUnique({ where: { id: body.fieldId } }));
    if (body.caseLeadId) found(await tx.user.findFirst({ where: { id: body.caseLeadId, role: "PROJECT_LEAD", active: true } }));
    await tx.project.update({ where: { id: projectId }, data: { programFieldId: body.fieldId, caseLeadId: body.caseLeadId } });
    await audit(tx, actor.id, "ORGANIZATION", projectId, "PROJECT_FIELD_REVIEWED", undefined, body);
    return { ok: true };
  }));
  route(router, "patch", "/case-access/:id", { tags, summary: "Grant independent case notes, attachments and personal export permissions", roles: admins,
    body: z.object({ notes: z.boolean(), attachments: z.boolean(), exportPersonal: z.boolean() }),
  }, ({ actor, body, id: userId }) => db.$transaction(async tx => {
    found(await tx.user.findFirst({ where: { id: userId, role: "CASE_MANAGER" } }));
    await tx.caseAccess.upsert({ where: { userId }, update: body, create: { userId, ...body } });
    await audit(tx, actor.id, "USER", userId, "CASE_PERMISSIONS_UPDATED", undefined, body);
    return { ok: true };
  }));
  route(router, "get", "/departments", { tags, summary: "List departments", roles: ["SYSADMIN", "HR"] }, () =>
    db.department.findMany({ orderBy: { name: "asc" } }));
  route(router, "post", "/departments", { tags, summary: "Create a department", roles: admins, body: department }, ({ actor, body }) =>
    db.$transaction(async tx => {
      const row = await tx.department.create({ data: body });
      await audit(tx, actor.id, "ORGANIZATION", row.id, "DEPARTMENT_CREATED");
      return row;
    }));
  route(router, "patch", "/departments/:id", { tags, summary: "Update a department", roles: admins, body: department }, ({ actor, body, id: departmentId }) =>
    financialTransaction(async tx => {
      const row = await tx.department.update({ where: { id: departmentId }, data: body });
      await audit(tx, actor.id, "ORGANIZATION", row.id, "DEPARTMENT_UPDATED");
      return row;
    }));
  route(router, "get", "/projects", { tags, summary: "List accessible projects", roles: organizationRoles }, ({ actor }) => db.project.findMany({
    where: ["OPERATIONS", "PROJECT_LEAD"].includes(actor.role) ? { OR: [
      { memberships: { some: { userId: actor.id } } }, { rules: { some: { active: true, userId: actor.id } } },
      { department: { rules: { some: { active: true, userId: actor.id } } } },
    ] } : {},
    include: { department: true },
    orderBy: { name: "asc" },
  }));
  route(router, "post", "/projects", { tags, summary: "Create a project", roles: admins, body: project }, ({ actor, body }) =>
    financialTransaction(async tx => {
      const row = await tx.project.create({ data: body });
      await audit(tx, actor.id, "ORGANIZATION", row.id, "PROJECT_CREATED");
      return row;
    }));
  route(router, "patch", "/projects/:id", { tags, summary: "Update project metadata or deactivate a project", roles: admins, body: project.omit({ departmentId: true }) }, ({ actor, body, id: projectId }) =>
    financialTransaction(async tx => {
      const row = await tx.project.update({ where: { id: projectId }, data: body });
      await audit(tx, actor.id, "ORGANIZATION", row.id, "PROJECT_UPDATED");
      return row;
    }));
  route(router, "post", "/projects/:id/membership", {
    tags, summary: "Grant or remove project membership", roles: admins, body: z.object({ userId: id, enabled: z.boolean() }),
  }, ({ actor, body, id: projectId }) => financialTransaction(async tx => {
    const key = { userId: body.userId, projectId };
    if (body.enabled) await tx.membership.upsert({ where: { userId_projectId: key }, create: key, update: {} });
    else await tx.membership.deleteMany({ where: key });
    await audit(tx, actor.id, "ORGANIZATION", projectId, "PROJECT_MEMBERSHIP", undefined, body);
    return { ok: true };
  }));

  route(router, "get", "/treasuries", { tags, summary: "List treasuries", roles: [...financeReaders, "FUNDRAISER"] }, ({ actor }) =>
    db.treasury.findMany({ where: actor.role === "FUNDRAISER" ? { active: true } : {}, orderBy: { name: "asc" } }));
  route(router, "post", "/treasuries", { tags, summary: "Create a treasury with the reviewed cash or bank mapping", roles: ["FINANCE_LEAD"], body: treasury }, ({ actor, body }) =>
    financialTransaction(async tx => {
      const account = found(await tx.account.findUnique({ where: { code: body.kind === "CASH" ? "1010" : "1020" } }));
      const row = await tx.treasury.create({ data: { ...body, accountId: account.id } });
      await audit(tx, actor.id, "ORGANIZATION", row.id, "TREASURY_CREATED");
      return row;
    }));
  route(router, "patch", "/treasuries/:id", { tags, summary: "Edit treasury name and status", roles: ["FINANCE_LEAD"], body: treasury.omit({ kind: true }) }, ({ actor, body, id: treasuryId }) =>
    financialTransaction(async tx => {
      const row = await tx.treasury.update({ where: { id: treasuryId }, data: body });
      await audit(tx, actor.id, "ORGANIZATION", row.id, "TREASURY_UPDATED");
      return row;
    }));
  route(router, "get", "/funds", { tags, summary: "List funds", roles: [...financeReaders, "FUNDRAISER"] }, ({ actor }) =>
    db.fund.findMany({ where: actor.role === "FUNDRAISER" ? { active: true } : {}, include: { projects: true }, orderBy: { name: "asc" } }));
  route(router, "post", "/funds", { tags, summary: "Create a fund and set project restrictions", roles: ["FINANCE_LEAD"], body: fund }, ({ actor, body }) =>
    financialTransaction(async tx => {
      const { projectIds, ...fields } = body;
      check(!fields.restriction || projectIds.length > 0, "FUND_PROJECT", "حدد مشروعاً مؤهلاً للصندوق المقيّد.", 422);
      const row = await tx.fund.create({ data: { ...fields, projects: { create: [...new Set(projectIds)].map(projectId => ({ projectId })) } } });
      await audit(tx, actor.id, "ORGANIZATION", row.id, "FUND_CREATED");
      return row;
    }));
  route(router, "patch", "/funds/:id", { tags, summary: "Rename or deactivate a fund", roles: ["FINANCE_LEAD"], body: fund.pick({ name: true, active: true }) }, ({ actor, body, id: fundId }) =>
    financialTransaction(async tx => {
      const row = await tx.fund.update({ where: { id: fundId }, data: body });
      await audit(tx, actor.id, "ORGANIZATION", row.id, "FUND_UPDATED");
      return row;
    }));
}
