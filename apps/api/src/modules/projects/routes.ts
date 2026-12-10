import { Prisma, ProjectState } from "@prisma/client";
import type { Router } from "express";
import { z } from "zod";
import { db, decimal, total, type Money, type Tx } from "../../db.js";
import { found } from "../../errors.js";
import { route } from "../../http.js";
import { cairoDate, id, pageQuery, pageResult, pageSize, skip } from "../../validation.js";
import { approverScope, assignedApprovers } from "../approvals/service.js";
import { financeReaders, type Actor } from "../identity/security.js";
import { expenseScope } from "../operations/service.js";
import { directoryScope as scope, projectDetailRoles as detailRoles, projectReaders as readers } from "./access.js";
import { actorView } from "../audit/service.js";

const tags = ["Project directory"];
const projectFilters = pageQuery.pick({ page: true, search: true }).extend({
  state: z.enum(ProjectState).optional(), leadId: id.optional(),
  progress: z.enum(["FUNDRAISING", "BLOCKED", "LATE", "COMPLETE"]).optional(),
});
const movementFilter = z.enum(["FUNDING", "COLLECTED", "PAID", "RESERVED", "REMAINING", "AVAILABLE"]);

function progressFilter(value: string | undefined): Prisma.ProjectWhereInput {
  if (value === "FUNDRAISING" || value === "COMPLETE") return { draft: false, active: true };
  if (value === "BLOCKED") return { stages: { some: { state: "BLOCKED" } } };
  if (value === "LATE") {
    const cutoff = new Date(cairoDate() + "T00:00:00.000Z");
    return { AND: [{ state: { not: "COMPLETED" }, draft: false }, { OR: [
      { endDate: { lt: cutoff } }, { stages: { some: { state: { not: "COMPLETED" }, expectedOn: { lt: cutoff } } } },
    ] }] };
  }
  return {};
}

const projectFields = {
  department: { select: { id: true, name: true, active: true } }, lead: { select: actorView },
} satisfies Prisma.ProjectInclude;
const financialView = (actor: Actor) => detailRoles.includes(actor.role) || actor.role === "DIRECTOR";

type Movement = {
  projectId: string; id: string; kind: "FUNDING" | "PAID" | "RESERVED"; amount: Money; date: Date;
  fund: string; receiptId: string | null; expenseId: string | null; paymentId: string | null; number: number | null; purpose: string | null;
};

function movements(ids: string[]) {
  return Prisma.sql`
    WITH dedicated AS (
      SELECT fp."fundId", min(fp."projectId") AS "projectId" FROM "FundProject" fp
      JOIN "Fund" f ON f.id = fp."fundId" WHERE f.restriction IS NOT NULL
      GROUP BY fp."fundId" HAVING count(*) = 1
    ), reserved AS (
      SELECT e."projectId", e.id AS "expenseId", e.purpose, e.number, v.id, v."createdAt", f.name AS fund,
        (d."projectId" IS DISTINCT FROM e."projectId" AND a."projectId" IS DISTINCT FROM e."projectId") AS shared, v.amount - v.released AS committed,
        coalesce((SELECT sum(u.amount) FROM "PaymentUse" u JOIN "Payment" p ON p.id = u."paymentId"
          WHERE u."reservationId" = v.id AND p.status = 'POSTED'), 0) AS paid
      FROM "Reservation" v JOIN "Expense" e ON e.id = v."expenseId" JOIN "Fund" f ON f.id = v."fundId"
      LEFT JOIN dedicated d ON d."fundId" = v."fundId"
      LEFT JOIN "ReceiptAllocation" a ON a.id = v."allocationId"
      WHERE e."projectId" IN (${Prisma.join(ids)})
    ), movements AS (
      SELECT coalesce(a."projectId", d."projectId") AS "projectId", a.id, 'FUNDING' AS kind, a.amount, r.date::timestamp AS date, f.name AS fund,
        r.id AS "receiptId", NULL::text AS "expenseId", NULL::text AS "paymentId", r.number, NULL::text AS purpose
      FROM "ReceiptAllocation" a LEFT JOIN dedicated d ON a."fundId" = d."fundId"
      JOIN "Receipt" r ON r.id = a."receiptId" AND r.status = 'CONFIRMED'
      JOIN "Fund" f ON f.id = a."fundId" WHERE coalesce(a."projectId", d."projectId") IN (${Prisma.join(ids)})
      UNION ALL
      SELECT "projectId", id, 'FUNDING', committed, "createdAt", fund, NULL, "expenseId", NULL, number, purpose
      FROM reserved WHERE shared AND committed > 0
      UNION ALL
      SELECT "projectId", id, 'RESERVED', committed - paid, "createdAt", fund, NULL, "expenseId", NULL, number, purpose
      FROM reserved WHERE committed > paid
      UNION ALL
      SELECT r."projectId", r.id, 'PAID', u.amount, p.date::timestamp, r.fund, NULL, r."expenseId", p.id, p.number, r.purpose
      FROM reserved r JOIN "PaymentUse" u ON u."reservationId" = r.id JOIN "Payment" p ON p.id = u."paymentId" AND p.status = 'POSTED'
    )`;
}

async function summaries(tx: Tx, ids: string[]) {
  if (!ids.length) return new Map();
  const rows = await tx.$queryRaw<{ projectId: string; received: Money; reserved: Money; paid: Money; collected: Money }[]>`
    ${movements(ids)}
    SELECT "projectId", coalesce(sum(amount) FILTER (WHERE kind = 'FUNDING'), 0) AS received,
      coalesce(sum(amount) FILTER (WHERE kind = 'FUNDING' AND "receiptId" IS NOT NULL), 0) AS collected,
      coalesce(sum(amount) FILTER (WHERE kind = 'RESERVED'), 0) AS reserved,
      coalesce(sum(amount) FILTER (WHERE kind = 'PAID'), 0) AS paid
    FROM movements GROUP BY "projectId"`;
  return new Map(rows.map(row => [row.projectId, { totals: totals(row), collected: row.collected }]));
}

function totals(row?: { received: Money; reserved: Money; paid: Money }) {
  const { received, reserved, paid } = row ?? { received: decimal(0), reserved: decimal(0), paid: decimal(0) };
  return { received, reserved, paid, remaining: received.minus(paid), available: received.minus(paid).minus(reserved) };
}

async function verifiedProject(tx: Tx, actor: Actor, projectId: string) {
  return found(await tx.project.findFirst({ where: { AND: [scope(actor), { id: projectId }] }, include: projectFields }));
}
const snapshot = { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead } as const;

export function projectRoutes(router: Router) {
  route(router, "get", "/project-directory", { tags, summary: "Search and page scoped projects", roles: readers, query: projectFilters },
    ({ actor, query }) => db.$transaction(async tx => {
      const where: { AND: Prisma.ProjectWhereInput[] } = { AND: [scope(actor), {
        OR: [{ name: { contains: query.search, mode: "insensitive" } }, { code: { contains: query.search, mode: "insensitive" } }],
        state: query.progress === "COMPLETE" ? "COMPLETED" : query.state, leadId: query.leadId, ...progressFilter(query.progress),
      }] } satisfies Prisma.ProjectWhereInput;
      const matchesFunding = query.progress === "FUNDRAISING";
      if (matchesFunding) {
        const targets = await tx.project.findMany({ where: { AND: [where, { target: { gt: 0 } }] }, select: { id: true, target: true } });
        const funding = await summaries(tx, targets.map(row => row.id));
        where.AND.push({ id: { in: financialView(actor) ? targets.filter(row => (funding.get(row.id)?.collected ?? decimal(0)).lt(row.target!)).map(row => row.id) : [] } });
      }
      const [items, count, leads] = await Promise.all([
        tx.project.findMany({ where, skip: skip(query), take: pageSize, orderBy: [{ name: "asc" }, { id: "asc" }], include: projectFields }),
        tx.project.count({ where }),
        tx.user.findMany({ where: { ledProjects: { some: scope(actor) } }, select: actorView, orderBy: [{ name: "asc" }, { id: "asc" }] }),
      ]);
      const values = financialView(actor) ? await summaries(tx, items.map(row => row.id)) : undefined;
      return {
        ...pageResult(items.map(row => ({ ...row, target: values ? row.target : null, collected: values ? values.get(row.id)?.collected ?? decimal(0) : null, totals: values ? values.get(row.id)?.totals ?? totals() : null })), count, query),
        asOf: cairoDate(), leads,
      };
    }, snapshot));

  route(router, "get", "/project-directory/:id", { tags, summary: "Project overview and scoped balances", roles: readers },
    ({ actor, id }) => db.$transaction(async tx => {
      const project = await verifiedProject(tx, actor, id);
      const expenseAccess = detailRoles.includes(actor.role);
      const allowedFinance = financialView(actor);
      const where = { AND: [{ projectId: id }, expenseScope(actor)] };
      const [projectTotals, queued, states, pledged, pledgedReceipts] = await Promise.all([
        allowedFinance ? summaries(tx, [id]) : undefined,
        expenseAccess ? tx.expense.findMany({
          where: { AND: [where, { status: "SUBMITTED" }] }, orderBy: { number: "asc" }, take: 5,
          select: { id: true, number: true, purpose: true, amount: true, creatorId: true },
        }) : [],
        expenseAccess ? tx.expense.groupBy({ by: ["status"], where, _count: { _all: true } }) : [],
        allowedFinance ? tx.pledge.aggregate({ where: { projectId: id }, _sum: { amount: true } }) : undefined,
        allowedFinance ? tx.receipt.aggregate({ where: { status: "CONFIRMED", pledge: { projectId: id } }, _sum: { amount: true } }) : undefined,
      ]);
      const pending = await Promise.all(queued.map(async row => ({
        id: row.id, number: row.number, purpose: row.purpose,
        approvers: project.active && project.department.active
          ? [...new Map((await assignedApprovers(tx, id, project.departmentId, row.amount, row.creatorId)).map(item => [item.user.id, item.user])).values()]
          : [],
      })));
      const promised = pledged?._sum.amount;
      const collected = pledgedReceipts?._sum.amount ?? decimal(0);
      return {
        pledges: promised ? { promised, collected, outstanding: promised.minus(collected) } : null,
        project: { ...project, target: allowedFinance ? project.target : null }, totals: projectTotals ? projectTotals.get(id)?.totals ?? totals() : null,
        collected: projectTotals ? projectTotals.get(id)?.collected ?? decimal(0) : null,
        asOf: cairoDate(), pending, states: states.map(row => ({ status: row.status, count: row._count._all })),
        canSeeMovements: expenseAccess,
      };
    }, snapshot));

  route(router, "get", "/project-directory/:id/movements", {
    tags, summary: "Paged movements behind project totals", roles: detailRoles,
    query: pageQuery.pick({ page: true }).extend({ kind: movementFilter.default("AVAILABLE") }),
  }, ({ actor, id, query }) => db.$transaction(async tx => {
    const project = await verifiedProject(tx, actor, id);
    const where = query.kind === "AVAILABLE" ? Prisma.empty
      : query.kind === "COLLECTED" ? Prisma.sql`WHERE kind = 'FUNDING' AND "receiptId" IS NOT NULL`
      : query.kind === "REMAINING" ? Prisma.sql`WHERE kind <> 'RESERVED'` : Prisma.sql`WHERE kind = ${query.kind}`;
    const [items, counts, values] = await Promise.all([
      tx.$queryRaw<Movement[]>`${movements([id])} SELECT * FROM movements ${where}
        ORDER BY date DESC, id, kind, "paymentId" OFFSET ${skip(query)} LIMIT ${pageSize}`,
      tx.$queryRaw<{ count: number }[]>`${movements([id])} SELECT count(*)::int AS count FROM movements ${where}`,
      summaries(tx, [id]),
    ]);
    return {
      project: { id, name: project.name }, asOf: cairoDate(), totals: values.get(id)?.totals ?? totals(), collected: values.get(id)?.collected ?? decimal(0),
      ...pageResult(items.map(({ receiptId, number, ...row }) => ({
        ...row,
        ...(financeReaders.includes(actor.role) ? { receiptId, number } : row.expenseId ? { number } : {}),
        amount: ["AVAILABLE", "REMAINING"].includes(query.kind) && row.kind !== "FUNDING" ? row.amount.negated() : row.amount,
      })), counts[0]?.count ?? 0, query),
    };
  }, snapshot));

  route(router, "get", "/project-directory/:id/records", {
    tags, summary: "Paged expenses or documents for an accessible project", roles: detailRoles,
    query: pageQuery.pick({ page: true }).extend({ documents: z.literal("1").optional() }),
  }, ({ actor, id, query }) => db.$transaction(async tx => {
    await verifiedProject(tx, actor, id);
    const expenseWhere = { AND: [{ projectId: id }, expenseScope(actor)] };
    if (!query.documents) {
      const [items, count] = await Promise.all([
        tx.expense.findMany({ where: expenseWhere, skip: skip(query), take: pageSize, orderBy: { number: "desc" },
          select: { id: true, number: true, purpose: true, amount: true, status: true } }),
        tx.expense.count({ where: expenseWhere }),
      ]);
      return pageResult(items, count, query);
    }
    const expenses = await tx.expense.findMany({ where: expenseWhere, select: { id: true } });
    const payments = await tx.payment.findMany({ where: { expense: expenseWhere }, select: { id: true } });
    const where = { OR: [
      { kind: "EXPENSE", recordId: { in: expenses.map(row => row.id) } },
      { kind: "PAYMENT", recordId: { in: payments.map(row => row.id) } },
    ] } satisfies Prisma.AttachmentWhereInput;
    const [items, count] = await Promise.all([
      tx.attachment.findMany({ where, skip: skip(query), take: pageSize, orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        select: { id: true, filename: true, kind: true, recordId: true, createdAt: true } }),
      tx.attachment.count({ where }),
    ]);
    return pageResult(items, count, query);
  }, snapshot));

  route(router, "get", "/workspace-summary", { tags, summary: "Counts within the signed-in role's scope", roles: [...readers, "ACCOUNTANT", "FUNDRAISER", "EMPLOYEE"] },
    async ({ actor }) => {
      const projectAccess = detailRoles.includes(actor.role) || actor.role === "DIRECTOR";
      const projectCounts = projectAccess ? await db.project.groupBy({ by: ["state"], where: scope(actor), _count: { _all: true } }) : [];
      const awaitingApproval = ["PROJECT_LEAD", "FINANCE_LEAD"].includes(actor.role) ? await db.expense.count({ where: {
        AND: [expenseScope(actor), { status: "SUBMITTED", OR: await approverScope(actor.id), project: { active: true, department: { active: true } } }],
      } }) : 0;
      const returned = actor.role === "OPERATIONS" ? await db.expense.count({ where: { creatorId: actor.id, status: "RETURNED", AND: [expenseScope(actor)] } })
        : actor.role === "FUNDRAISER" ? await db.receipt.count({ where: { creatorId: actor.id, status: "RETURNED" } }) : 0;
      const projectTotals = actor.role === "PROJECT_LEAD" ? await db.$transaction(async tx => {
        const projects = await tx.project.findMany({ where: scope(actor), select: { id: true } });
        const balances = [...(await summaries(tx, projects.map(row => row.id))).values()];
        return { collected: total(balances, row => row.collected), received: total(balances, row => row.totals.received),
          available: total(balances, row => row.totals.available) };
      }, snapshot) : undefined;
      return { projectCounts: projectCounts.map(row => ({ state: row.state, count: row._count._all })), awaitingApproval, returned, totals: projectTotals };
    });
}
