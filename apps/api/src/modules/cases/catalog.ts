import type { Router } from "express";
import { z } from "zod";
import { db, type Tx } from "../../db.js";
import { check, found } from "../../errors.js";
import { route } from "../../http.js";
import { id, short } from "../../validation.js";
import { audit } from "../audit/service.js";
import { idempotentAction } from "../identity/idempotency.js";
import type { Actor } from "../identity/security.js";
import { projectScope } from "./access.js";

const tags = ["Service catalog"];
const input = z.object({ name: short, unit: short, projectIds: z.array(id).max(100), programIds: z.array(short).max(30) });
const catalogSelect = { id: true, name: true, unit: true } as const;

export async function projectServices(tx: Tx, projectId: string, programId: string) {
  return tx.serviceType.findMany({
    where: { active: true, OR: [{ projects: { some: { projectId } } }, { programs: { some: { programId } } }] },
    select: catalogSelect, orderBy: { name: "asc" },
  });
}

async function links(tx: Tx, actor: Actor, body: z.infer<typeof input>) {
  const projectIds = [...new Set(body.projectIds)];
  const programIds = [...new Set(body.programIds)];
  check(projectIds.length || programIds.length, "SERVICE_SCOPE", "اختر برنامجًا أو مشروعًا يقدم الخدمة.", 422);
  const [projects, programs] = await Promise.all([
    tx.project.count({ where: { id: { in: projectIds }, ...projectScope(actor) } }),
    tx.program.count({ where: { id: { in: programIds } } }),
  ]);
  check(projects === projectIds.length && programs === programIds.length, "SERVICE_SCOPE", "اختر مشروعات ضمن نطاقك وبرامج مسجلة.", 422);
  return { projects: { create: projectIds.map(projectId => ({ projectId })) }, programs: { create: programIds.map(programId => ({ programId })) } };
}

export function serviceCatalogRoutes(router: Router) {
  route(router, "get", "/service-catalog", { tags, summary: "Operational service definitions and assignments", roles: ["OPERATIONS"] },
    async ({ actor }) => {
      const [items, projects, programs] = await Promise.all([
        db.serviceType.findMany({ orderBy: { name: "asc" }, include: {
          projects: { include: { project: { select: { id: true, name: true } } } },
          programs: { include: { program: { select: { id: true, unit: { select: { name: true } } } } } },
        } }),
        db.project.findMany({ where: projectScope(actor), select: { id: true, name: true }, orderBy: { name: "asc" } }),
        db.program.findMany({ select: { id: true, unit: { select: { name: true } } }, orderBy: { id: "asc" } }),
      ]);
      return { items, projects, programs };
    });
  route(router, "post", "/service-catalog", { tags, summary: "Add a service definition", roles: ["OPERATIONS"], body: input, idempotent: true },
    ({ req, actor, body }) => idempotentAction(req, actor, "service.create", body, async tx => {
      const row = await tx.serviceType.create({ data: { name: body.name, unit: body.unit, ...await links(tx, actor, body) }, select: catalogSelect });
      await audit(tx, actor.id, "SERVICE_TYPE", row.id, "SERVICE_TYPE_CREATED");
      return row;
    }));
  route(router, "patch", "/service-catalog/:id", { tags, summary: "Enable or disable future delivery without modifying history", roles: ["OPERATIONS"],
    body: z.object({ active: z.boolean() }),
  }, ({ actor, id, body }) => db.$transaction(async tx => {
    const row = found(await tx.serviceType.findUnique({ where: { id } }));
    const outsideScope = await tx.serviceProject.count({ where: { serviceTypeId: id, project: { NOT: projectScope(actor) } } });
    check(!outsideScope, "SERVICE_SCOPE", "هذه الخدمة مرتبطة بمشروعات خارج نطاقك.", 403);
    if (row.active !== body.active) {
      await tx.serviceType.update({ where: { id }, data: body });
      await audit(tx, actor.id, "SERVICE_TYPE", id, body.active ? "SERVICE_TYPE_ENABLED" : "SERVICE_TYPE_DISABLED");
    }
    return { id, active: body.active };
  }));
}
