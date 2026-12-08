import { Prisma, ReviewState, type Role } from "@prisma/client";
import type { Router } from "express";
import { z } from "zod";
import { db } from "../../db.js";
import { route } from "../../http.js";
import { pageQuery, pageResult, pageSize, skip } from "../../validation.js";
import { employeeInput, employeeScope, employeeSummary, leaveInput, leaveScope, leaveTransition, readEmployee, readLeave, reviewLeave, saveEmployee, saveLeave } from "./service.js";

const tags = ["HR"];
const selfService: Role[] = ["HR", "EMPLOYEE", "OPERATIONS", "PROJECT_LEAD", "FUNDRAISER", "ACCOUNTANT", "FINANCE_LEAD"];
export function hrRoutes(router: Router) {
  route(router, "get", "/employees", { tags, summary: "List employees within HR or management scope", roles: selfService, query: pageQuery }, async ({ actor, query }) => {
    const where: Prisma.EmployeeWhereInput = { AND: [employeeScope(actor), { name: { contains: query.search, mode: "insensitive" } }] };
    const [items, count] = await db.$transaction([
      db.employee.findMany({ where, select: employeeSummary, skip: skip(query), take: pageSize, orderBy: { number: "asc" } }),
      db.employee.count({ where }),
    ]);
    return pageResult(items, count, query);
  });
  route(router, "get", "/employees/:id", { tags, summary: "Get employee details within HR or management scope", roles: selfService }, ({ actor, id }) => readEmployee(actor, id));
  route(router, "post", "/employees", { tags, summary: "Create an employee with or without a login", roles: ["HR"], body: employeeInput }, ({ actor, body }) =>
    db.$transaction(tx => saveEmployee(tx, actor, body)));
  route(router, "patch", "/employees/:id", { tags, summary: "Update employee and management relationship", roles: ["HR"], body: employeeInput }, ({ actor, body, id }) =>
    db.$transaction(tx => saveEmployee(tx, actor, body, id)));
  route(router, "get", "/leave", { tags, summary: "List personal and directly managed leave requests", roles: selfService, query: pageQuery }, async ({ actor, query }) => {
    const status = z.enum(ReviewState).safeParse(query.pending ? "SUBMITTED" : query.status);
    const where: Prisma.LeaveRequestWhereInput = { AND: [
      leaveScope(actor),
      { status: status.success ? status.data : undefined, employee: { name: { contains: query.search, mode: "insensitive" }, ...(query.pending && { manager: { userId: actor.id, active: true } }) } },
    ] };
    const [items, count] = await db.$transaction([
      db.leaveRequest.findMany({ where, skip: skip(query), take: pageSize, orderBy: { number: "desc" }, include: { employee: { select: { id: true, name: true } } } }),
      db.leaveRequest.count({ where }),
    ]);
    return pageResult(items, count, query);
  });
  route(router, "get", "/leave/:id", { tags, summary: "Leave request and history", roles: selfService }, ({ actor, id }) => readLeave(actor, id));
  route(router, "post", "/leave", { tags, summary: "Draft a personal leave request", roles: selfService, body: leaveInput }, ({ actor, body }) =>
    db.$transaction(tx => saveLeave(tx, actor, body)));
  route(router, "patch", "/leave/:id", { tags, summary: "Revise personal leave draft", roles: selfService, body: leaveInput }, ({ actor, body, id }) =>
    db.$transaction(tx => saveLeave(tx, actor, body, id)));
  route(router, "post", "/leave/:id/review", { tags, summary: "Submit, review or cancel a leave request", roles: selfService, body: leaveTransition }, ({ actor, body, id }) =>
    db.$transaction(tx => reviewLeave(tx, actor, id, body)));
}
