import type { Router } from "express";
import { z } from "zod";
import { db, financialTransaction } from "../../db.js";
import { check } from "../../errors.js";
import { route } from "../../http.js";
import { amount, id } from "../../validation.js";
import { audit } from "../audit/service.js";

const tags = ["Approvals"];
const rule = z.object({ userId: id, projectId: id.optional(), departmentId: id.optional(), limit: amount })
  .refine(body => Boolean(body.projectId) !== Boolean(body.departmentId), { path: ["projectId"] });

export function approvalRoutes(router: Router) {
  route(router, "get", "/approval-rules", { tags, summary: "List expense approval rules", roles: ["SYSADMIN"] }, () =>
    db.approvalRule.findMany({ include: { user: { select: { name: true } }, project: true, department: true }, orderBy: { id: "asc" } }));
  route(router, "post", "/approval-rules", { tags, summary: "Assign an expense approver and amount limit", roles: ["SYSADMIN"], body: rule }, ({ actor, body }) =>
    financialTransaction(async tx => {
      const target = await tx.user.findUnique({ where: { id: body.userId } });
      check(target?.active && ["PROJECT_LEAD", "FINANCE_LEAD"].includes(target.role), "APPROVER_ROLE", "اختر مسؤول اعتماد نشطاً.", 422);
      const row = await tx.approvalRule.create({ data: body });
      await audit(tx, actor.id, "ORGANIZATION", row.id, "APPROVAL_RULE_CREATED", undefined, body);
      return row;
    }));
  route(router, "patch", "/approval-rules/:id", {
    tags, summary: "Change an approval limit or deactivate an assignment", roles: ["SYSADMIN"],
    body: z.object({ limit: amount, active: z.boolean() }),
  }, ({ actor, body, id: ruleId }) => financialTransaction(async tx => {
    const row = await tx.approvalRule.update({ where: { id: ruleId }, data: body });
    await audit(tx, actor.id, "ORGANIZATION", row.id, "APPROVAL_RULE_UPDATED", undefined, body);
    return row;
  }));
}
