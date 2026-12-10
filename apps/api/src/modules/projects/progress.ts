import { ProgressCondition, StageState, type Prisma } from "@prisma/client";
import type { Router } from "express";
import { z } from "zod";
import { db, type Tx } from "../../db.js";
import { check, found } from "../../errors.js";
import { route } from "../../http.js";
import { accountingDate, amount, cairoDate, date, id, note, short } from "../../validation.js";
import { actorView, audit } from "../audit/service.js";
import { idempotentAction } from "../identity/idempotency.js";
import type { Actor } from "../identity/security.js";
import { directoryScope, executionRole, executionScope, projectDetailRoles } from "./access.js";

const tags = ["Project execution"];
export const wellStages = ["دراسة الاحتياج", "معاينة واختيار الموقع", "استكمال الموافقات وإتاحة الأرض",
  "تجهيز الموقع والتعاقد", "الحفر", "تركيب المضخة والاختبارات", "التسليم والتشغيل"];
const code = z.string().trim().regex(/^[A-Z0-9][A-Z0-9-]{1,39}$/);
const projectInput = z.object({
  name: short, code, purpose: note.optional(), location: short.optional(), endDate: date.optional(),
  fieldId: short.optional(), leadId: id.optional(), target: amount.optional(), draft: z.boolean(),
});
const stageFields = z.object({ name: short, ownerId: id.optional(), expectedOn: date.optional() });
const writeRoles = ["OPERATIONS", "PROJECT_LEAD"] as const;
const progressReaders = [...projectDetailRoles, "DIRECTOR" as const];
const attach = { id: true, filename: true, bytes: true } as const;
const toDate = (value?: string) => value ? accountingDate(value) : null;

async function executable(tx: Tx, actor: Actor, projectId: string, lock = false) {
  if (lock) await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${projectId} FOR UPDATE`;
  return found(await tx.project.findFirst({ where: { AND: [{ id: projectId }, executionScope(actor)] } }));
}

async function definition(tx: Tx, body: z.infer<typeof projectInput>) {
  check(body.draft || (body.fieldId && body.leadId && body.purpose && body.location && body.endDate),
    "PROJECT_REQUIRED", "أكمل المجال والمسؤول والوصف والموقع والموعد قبل نشر المشروع.", 422);
  if (body.fieldId) found(await tx.programField.findUnique({ where: { id: body.fieldId } }));
  if (body.leadId) found(await tx.user.findFirst({ where: { id: body.leadId, role: "PROJECT_LEAD", active: true } }));
  return { name: body.name, code: body.code, purpose: body.purpose ?? "", location: body.location ?? null, endDate: toDate(body.endDate),
    programFieldId: body.fieldId ?? null, leadId: body.leadId ?? null, target: body.target ?? null, draft: body.draft };
}

async function stageOwner(tx: Tx, projectId: string, ownerId?: string) {
  if (!ownerId) return;
  found(await tx.user.findFirst({ where: { id: ownerId, active: true, role: { in: [...writeRoles] }, OR: [
    { ledProjects: { some: { id: projectId } } },
    { caseProjects: { some: { id: projectId } } },
    { memberships: { some: { projectId } } },
  ] }, select: { id: true } }));
}

export async function projectAttachmentAccess(tx: Tx, actor: Actor, kind: "PROJECT_STAGE" | "PROJECT_UPDATE", id: string, writing: boolean) {
  const project = writing && executionRole(actor) ? executionScope(actor) : directoryScope(actor);
  check(writing ? executionRole(actor) : progressReaders.includes(actor.role), "PROJECT_EVIDENCE", "المستند غير متاح.", 404);
  if (kind === "PROJECT_STAGE") found(await tx.projectStage.findFirst({ where: { id, project }, select: { id: true } }));
  else found(await tx.projectUpdate.findFirst({ where: { id, project }, select: { id: true } }));
}

export function progressRoutes(router: Router) {
  route(router, "get", "/project-work-options", { tags, summary: "Project leads and reusable execution templates", roles: [...writeRoles] }, async ({ actor }) => {
    const [programs, staff] = await Promise.all([
      db.program.findMany({ include: { unit: { select: { name: true } }, fields: { orderBy: { name: "asc" } } }, orderBy: { id: "asc" } }),
      db.user.findMany({ where: { active: true, OR: [{ role: "PROJECT_LEAD" }, { id: actor.id }] }, select: { ...actorView, role: true }, orderBy: { name: "asc" } }),
    ]);
    return { programs, staff, wellStages };
  });
  route(router, "post", "/project-directory", { tags, summary: "Create a project with optional custom phases", roles: ["OPERATIONS"],
    body: projectInput.extend({ stages: z.array(short).max(30).optional() }), idempotent: true,
  }, ({ req, actor, body }) => idempotentAction(req, actor, "project.create", body, async tx => {
    const parameters = await definition(tx, body);
    const employee = await tx.employee.findFirst({ where: { userId: actor.id, active: true, department: { active: true } },
      select: { departmentId: true } });
    const departmentId = employee?.departmentId ?? found(await tx.department.findFirst({
      where: { active: true, organizationUnitId: "operations" }, select: { id: true }, orderBy: { name: "asc" },
    })).id;
    const row = await tx.project.create({ data: { ...parameters, active: !body.draft, departmentId,
      memberships: { create: { userId: actor.id } },
      stages: { create: body.stages?.map((name, index) => ({ name, position: index + 1, ownerId: parameters.leadId })) },
    }, select: { id: true, code: true } });
    await audit(tx, actor.id, "ORGANIZATION", row.id, "PROJECT_CREATED");
    return row;
  }));
  route(router, "patch", "/project-directory/:id", { tags, summary: "Complete or publish a previously assigned project", roles: ["OPERATIONS"], body: projectInput },
    ({ actor, id, body }) => db.$transaction(async tx => {
      const project = await executable(tx, actor, id, true);
      check(project.draft || !body.draft, "PROJECT_PUBLISHED", "المشروع المنشور لا يمكن إعادته إلى مسودة.");
      await tx.project.update({ where: { id }, data: { ...await definition(tx, body), active: project.draft ? !body.draft : project.active } });
      await audit(tx, actor.id, "ORGANIZATION", id, "PROJECT_UPDATED");
      return { id };
    }));
  route(router, "get", "/project-progress/:id", { tags, summary: "Scoped project phases, updates, and service counts", roles: progressReaders },
    ({ actor, id }) => db.$transaction(async tx => {
      const project = found(await tx.project.findFirst({ where: { AND: [{ id }, directoryScope(actor)] },
        select: { id: true, code: true, location: true, draft: true, lead: { select: actorView },
          programField: { include: { program: { include: { unit: { select: { name: true } } } } } } } }));
      const [stages, updates, current, services, editable] = await Promise.all([
        tx.projectStage.findMany({ where: { projectId: id }, include: { owner: { select: actorView } }, orderBy: { position: "asc" } }),
        tx.projectUpdate.findMany({ where: { projectId: id }, include: { stage: { select: { name: true } }, recordedBy: { select: actorView } },
          orderBy: [{ happenedOn: "desc" }, { createdAt: "desc" }], take: 30 }),
        tx.projectUpdate.findFirst({ where: { projectId: id }, orderBy: [{ happenedOn: "desc" }, { createdAt: "desc" }],
          select: { condition: true, reason: true } }),
        tx.caseDelivery.groupBy({ by: ["service", "unit"], where: { referral: { projectId: id } }, _count: { _all: true }, _sum: { quantity: true } }),
        executionRole(actor) ? tx.project.count({ where: { AND: [{ id }, executionScope(actor)] } }) : 0,
      ]);
      const attachments = await tx.attachment.findMany({
        where: { OR: [{ kind: "PROJECT_STAGE", recordId: { in: stages.map(row => row.id) } },
          { kind: "PROJECT_UPDATE", recordId: { in: updates.map(row => row.id) } }] },
        select: { ...attach, recordId: true }, orderBy: { createdAt: "asc" },
      });
      const staff = editable ? await tx.user.findMany({ where: { active: true, role: { in: [...writeRoles] }, OR: [
        { ledProjects: { some: { id } } }, { caseProjects: { some: { id } } }, { memberships: { some: { projectId: id } } },
      ] }, select: actorView, orderBy: { name: "asc" } }) : [];
      return { project, current, stages: stages.map(row => ({ ...row, attachments: attachments.filter(file => file.recordId === row.id) })),
        updates: updates.map(row => ({ ...row, attachments: attachments.filter(file => file.recordId === row.id) })),
        services, staff, editable: Boolean(editable) };
    }, { isolationLevel: "RepeatableRead" }));
  route(router, "post", "/project-progress/:id/stages", { tags, summary: "Append a phase to an assigned project", roles: [...writeRoles], body: stageFields },
    ({ actor, id, body }) => db.$transaction(async tx => {
      const project = await executable(tx, actor, id, true);
      await stageOwner(tx, id, body.ownerId);
      const latest = await tx.projectStage.aggregate({ where: { projectId: id }, _max: { position: true } });
      check((latest._max.position ?? 0) < 40, "PROJECT_STAGE_LIMIT", "بلغ المشروع الحد الأقصى لعدد المراحل.", 422);
      const row = await tx.projectStage.create({ data: { ...body, projectId: id, position: (latest._max.position ?? 0) + 1,
        ownerId: body.ownerId ?? project.leadId, expectedOn: toDate(body.expectedOn) } });
      if (project.state === "COMPLETED") {
        await tx.project.update({ where: { id }, data: { state: "IN_PROGRESS" } });
      }
      await audit(tx, actor.id, "PROJECT_STAGE", row.id, "PROJECT_STAGE_CREATED");
      return { id: row.id };
    }));
  route(router, "patch", "/project-stages/:id", { tags, summary: "Update a phase with version protection", roles: [...writeRoles],
    body: stageFields.extend({ state: z.enum(StageState), version: z.number().int().nonnegative(),
      startedOn: date.optional(), finishedOn: date.optional(), blocker: note.optional(), nextStep: short.optional(), reopenReason: note.optional() }),
  }, ({ actor, id, body }) => db.$transaction(async tx => {
    const scope: Prisma.ProjectStageWhereInput = { id, project: executionScope(actor) };
    const initial = found(await tx.projectStage.findFirst({ where: scope }));
    await executable(tx, actor, initial.projectId, true);
    const row = found(await tx.projectStage.findFirst({ where: scope }));
    check(row.version === body.version, "PROJECT_STAGE_CHANGED",
      `عُدّلت المرحلة بعد فتح النموذج. آخر تعديل ${new Intl.DateTimeFormat("ar-EG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Cairo" }).format(row.updatedAt)}. حدّث الصفحة قبل الحفظ.`);
    const reopening = row.state === "COMPLETED" && body.state !== "COMPLETED";
    check(!reopening || body.reopenReason, "PROJECT_STAGE_REOPEN", "اذكر سبب إعادة فتح المرحلة المكتملة.", 422);
    check(body.state !== "BLOCKED" || (body.blocker && body.nextStep), "PROJECT_STAGE_BLOCKED", "أدخل سبب التعطل وخطوة فكّه.", 422);
    const start = body.startedOn ?? (body.state !== "NOT_STARTED" ? row.startedOn?.toISOString().slice(0, 10) ?? cairoDate() : undefined);
    const finish = body.state === "COMPLETED" ? body.finishedOn ?? row.finishedOn?.toISOString().slice(0, 10) ?? cairoDate() : undefined;
    check((!start || start <= cairoDate()) && (!finish || (start && finish >= start && finish <= cairoDate())),
      "PROJECT_STAGE_DATES", "راجع تواريخ التنفيذ الفعلية.", 422);
    await stageOwner(tx, row.projectId, body.ownerId);
    await tx.projectStage.update({ where: { id }, data: { name: body.name, state: body.state, ownerId: body.ownerId ?? null,
      expectedOn: toDate(body.expectedOn), startedOn: toDate(start), finishedOn: toDate(finish),
      blocker: body.state === "BLOCKED" ? body.blocker : null, nextStep: body.nextStep ?? null, version: { increment: 1 } } });
    const [remaining, started] = await Promise.all([
      tx.projectStage.count({ where: { projectId: row.projectId, state: { not: "COMPLETED" } } }),
      tx.projectStage.count({ where: { projectId: row.projectId, state: { not: "NOT_STARTED" } } }),
    ]);
    await tx.project.update({ where: { id: row.projectId }, data: { state: !remaining ? "COMPLETED" : started ? "IN_PROGRESS" : "PLANNED" } });
    const event = await audit(tx, actor.id, "PROJECT_STAGE", id, reopening ? "PROJECT_STAGE_REOPENED" : "PROJECT_STAGE_UPDATED",
      reopening ? body.reopenReason : body.blocker, { previous: row.state, current: body.state });
    return { id, event: String(event.number) };
  }));
  route(router, "get", "/project-stages/:id/history", { tags, summary: "Phase change reasons", roles: progressReaders },
    async ({ actor, id }) => {
      await projectAttachmentAccess(db, actor, "PROJECT_STAGE", id, false);
      return db.auditEvent.findMany({ where: { kind: "PROJECT_STAGE", recordId: id }, include: { actor: { select: actorView } }, orderBy: { number: "asc" } });
    });
  route(router, "post", "/project-progress/:id/updates", { tags, summary: "Record an execution update without changing finance", roles: [...writeRoles],
    body: z.object({ happenedOn: date, summary: note, nextStep: short.optional(), dueOn: date.optional(), condition: z.enum(ProgressCondition),
      reason: note.optional(), stageId: id.optional() }), idempotent: true,
  }, async ({ req, actor, id, body }) => {
    await executable(db, actor, id);
    return idempotentAction(req, actor, "project.update:" + id, body, async tx => {
      await executable(tx, actor, id, true);
      check(body.happenedOn <= cairoDate() && (!body.dueOn || body.dueOn >= body.happenedOn), "PROJECT_UPDATE_DATES", "راجع تاريخ التحديث والموعد التالي.", 422);
      check(body.condition !== "WAITING_FUNDING" || body.reason, "PROJECT_UPDATE_FUNDING", "اذكر سبب انتظار التمويل.", 422);
      if (body.stageId) found(await tx.projectStage.findFirst({ where: { id: body.stageId, projectId: id } }));
      const record = await tx.projectUpdate.create({ data: { ...body, projectId: id, recordedById: actor.id,
        happenedOn: accountingDate(body.happenedOn), dueOn: toDate(body.dueOn) }, select: { id: true } });
      await audit(tx, actor.id, "PROJECT_UPDATE", record.id, "PROJECT_PROGRESS_RECORDED");
      return record;
    });
  });
}
