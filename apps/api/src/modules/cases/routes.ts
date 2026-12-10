import { CaseFollowupKind, CaseKind, CasePriority, FollowupOutcome, Prisma, ReferralState } from "@prisma/client";
import type { Router } from "express";
import { z } from "zod";
import { db, type Tx } from "../../db.js";
import { check, found } from "../../errors.js";
import { route } from "../../http.js";
import { accountingDate, amount, cairoDate, date, id, note, pageQuery, pageResult, pageSize, short, skip } from "../../validation.js";
import { actorView, audit } from "../audit/service.js";
import { idempotentAction } from "../identity/idempotency.js";
import { financeReaders, type Actor } from "../identity/security.js";
import { saveAttachment, withUploadedFile, type StoredUpload } from "../documents/upload.js";
import { expenseScope } from "../operations/service.js";
import { projectServices } from "./catalog.js";
import { access, caseAttachmentAccess, caseManagers, caseScope, lockReferral, openCase, ownedCase, projectActors, projectScope, referralScope } from "./access.js";

const tags = ["Case management"];
const member = z.object({ name: short, relationship: short.optional() });
const filters = pageQuery.pick({ page: true, search: true }).extend({
  region: short.optional(), state: z.enum(ReferralState).optional(),
});
const edit = z.object({
  title: short, region: short, contact: short.nullable(), researchedOn: date.nullable(),
  researcherId: id.nullable(), needs: note.nullable(), priority: z.enum(CasePriority),
  priorityReason: note.nullable(), sensitiveNotes: note.nullable().optional(), plan: note.nullable(),
  nextStep: short.nullable(), nextOn: date.nullable(), changeReason: note.optional(),
});
const create = edit.pick({ title: true, region: true }).extend({
  kind: z.enum(CaseKind), contact: short.optional(), existingCaseId: id.optional(),
  members: z.array(member).max(40),
});
const referralInput = z.object({
  personId: id.optional(), projectId: id, reason: note, instructions: note.optional(),
  referredOn: date, dueOn: date, followById: id,
  previousId: id.optional(), previousResult: note.optional(),
});
const deliveryInput = z.object({
  personId: id.optional(), deliveredOn: date, serviceTypeId: id.optional(), service: short.optional(), quantity: amount, unit: short.optional(), result: note,
  evidenceId: id.optional(), expenseId: id.optional(),
});
const followupInput = z.object({
  referralId: id.optional(), happenedOn: date, outcome: z.enum(FollowupOutcome), result: note, evidence: note.optional(),
  kind: z.enum(CaseFollowupKind).optional(), summary: note.optional(), nextStep: short.optional(), nextOn: date.optional(), nextOwnerId: id.optional(),
});
const projectView = { id: true, name: true } as const;
const fieldView = { select: { id: true, name: true, program: { select: { id: true, unit: { select: { name: true } } } } } } as const;
const listSelect = {
  id: true, code: true, title: true, region: true, kind: true, status: true,
  priority: true, nextOn: true, nextStep: true, assignee: { select: actorView },
} satisfies Prisma.CaseFileSelect;
const referralView = {
  id: true, state: true, referredOn: true, dueOn: true, instructions: true, returnReason: true,
  project: { select: projectView }, field: fieldView, followBy: { select: actorView },
  case: { select: { code: true, region: true, kind: true, status: true } },
} satisfies Prisma.CaseReferralSelect;

async function caseManager(tx: Tx, userId: string) {
  return found(await tx.user.findFirst({ where: { id: userId, role: "CASE_MANAGER", active: true }, select: actorView }));
}

async function registerMember(tx: Tx, caseId: string, householdId: string | null, input: z.infer<typeof member>) {
  return tx.caseMember.create({ data: {
    case: { connect: { id: caseId } }, relationship: input.relationship,
    person: { create: { name: input.name, householdId } },
  }, select: { personId: true } });
}

function dateNotFuture(value: string) {
  check(value <= cairoDate(), "FUTURE_DATE", "تاريخ التسجيل الفعلي يجب ألا يتجاوز اليوم.", 422);
}

async function recordFollowup(tx: Tx, actor: Actor, caseId: string, body: z.infer<typeof followupInput>, attachment?: StoredUpload) {
  const file = await ownedCase(tx, actor, caseId, true);
  if (attachment) await caseAttachmentAccess(tx, actor, "CASE_FILE", caseId, true);
  check(file.status !== "CLOSED", "CASE_CLOSED", "أعد فتح الحالة قبل إضافة متابعة.");
  if (body.outcome !== "MONITORING") openCase(file);
  dateNotFuture(body.happenedOn);
  const happenedOn = accountingDate(body.happenedOn);
  const referral = body.referralId ? found(await tx.caseReferral.findFirst({
    where: { id: body.referralId, caseId }, include: { field: true },
  })) : null;
  if (body.outcome !== "MONITORING") {
    const expected = body.outcome === "COMMUNITY_PARTICIPATION" ? "community" : "empowerment";
    check(referral && referral.field.programId === expected && body.evidence && (expected === "community" || referral.personId),
      "FOLLOWUP_EVIDENCE", "اختر إحالة من البرنامج المعني وسجّل دليل النتيجة.", 422);
    check(await tx.caseDelivery.count({ where: {
      referralId: referral.id, deliveredOn: { lt: happenedOn }, ...(referral.personId && { personId: referral.personId }),
    } }), "FOLLOWUP_DELIVERY", "سجّل خدمة فعلية بتاريخ سابق لتوثيق النتيجة.", 422);
  } else if (referral) check(happenedOn >= referral.referredOn, "FOLLOWUP_DATE", "تاريخ المتابعة يسبق الإحالة.", 422);
  const { nextOn, nextStep, nextOwnerId, ...fields } = body;
  const planned = Boolean(nextOn || nextStep || nextOwnerId);
  check(!planned || (nextOn && nextStep && nextOn >= body.happenedOn), "FOLLOWUP_PLAN",
    "حدّد الخطوة القادمة وموعدها بتاريخ لا يسبق حدوث المتابعة.", 422);
  if (nextOwnerId) await caseManager(tx, nextOwnerId);
  const newer = planned && await tx.caseFollowup.findFirst({
    where: { caseId, happenedOn: { gt: happenedOn } }, select: { id: true },
  });
  const result = await tx.caseFollowup.create({ data: { ...fields, happenedOn, caseId, nextStep, nextOn: nextOn ? accountingDate(nextOn) : null,
    nextOwnerId: planned ? nextOwnerId ?? actor.id : null, recordedById: actor.id }, select: { id: true } });
  if (attachment) await saveAttachment(tx, "CASE_FOLLOWUP", result.id, actor.id, attachment);
  if (planned && !newer) {
    await tx.caseFile.update({ where: { id: caseId }, data: { nextOn: accountingDate(nextOn!), nextStep, assigneeId: nextOwnerId ?? actor.id } });
  }
  await audit(tx, actor.id, "CASE_FILE", caseId, "CASE_FOLLOWUP_RECORDED", undefined, { followupId: result.id, outcome: body.outcome });
  return { ...result, reassigned: planned && !newer && !!nextOwnerId && nextOwnerId !== actor.id };
}

export function caseRoutes(router: Router) {
  route(router, "get", "/case-work-queue", {
    tags, summary: "Work requiring attention in the current case manager's assigned files", roles: caseManagers,
    respond: z.object({ items: z.array(z.object({
      caseId: id, code: z.string(), action: z.enum(["RESEARCH", "OPEN", "RETURNED", "FOLLOWUP", "UPCOMING"]),
      referralId: id.optional(), dueOn: date.optional(),
    })) }),
  }, async ({ actor }) => {
    const assigned = caseScope(actor);
    const record = { id: true, code: true } as const;
    const today = accountingDate(cairoDate());
    const previewSize = 5;
    const [drafts, returned, due, upcoming] = await db.$transaction([
      db.caseFile.findMany({
        where: { ...assigned, status: "DRAFT" },
        select: { ...record, researchedOn: true, researcherId: true, needs: true },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: previewSize,
      }),
      db.caseReferral.findMany({
        where: { state: "RETURNED", case: { ...assigned, status: "OPEN" } },
        select: { id: true, case: { select: record } },
        orderBy: [{ dueOn: "asc" }, { id: "asc" }], take: previewSize,
      }),
      db.caseFile.findMany({
        where: { ...assigned, status: { not: "CLOSED" }, nextOn: { lte: today } },
        select: { ...record, nextOn: true },
        orderBy: [{ nextOn: "asc" }, { id: "asc" }], take: previewSize,
      }),
      db.caseFile.findMany({
        where: { ...assigned, status: { not: "CLOSED" }, nextOn: { gt: today } },
        select: { ...record, nextOn: true }, orderBy: [{ nextOn: "asc" }, { id: "asc" }], take: previewSize,
      }),
    ], { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    return { items: [
      ...due.map(row => ({ caseId: row.id, code: row.code, action: "FOLLOWUP", dueOn: row.nextOn?.toISOString().slice(0, 10) })),
      ...returned.map(row => ({ caseId: row.case.id, code: row.case.code, action: "RETURNED", referralId: row.id })),
      ...upcoming.map(row => ({ caseId: row.id, code: row.code, action: "UPCOMING", dueOn: row.nextOn?.toISOString().slice(0, 10) })),
      ...drafts.map(row => ({
        caseId: row.id, code: row.code, action: row.researchedOn && row.researcherId && row.needs ? "OPEN" : "RESEARCH",
      })),
    ] };
  });
  route(router, "get", "/case-options", { tags, summary: "Operational programs, scope and case workers", roles: ["SYSADMIN", ...caseManagers, ...projectActors, "DIRECTOR", "FUNDRAISER"] },
    async ({ actor }) => {
      const canManage = actor.role === "CASE_MANAGER";
      const projects = await db.project.findMany({
        where: { ...(projectActors.includes(actor.role) ? projectScope(actor) : {}), ...(canManage && { active: true, programFieldId: { not: null } }) },
        select: { ...projectView, programFieldId: true, caseLeadId: actor.role === "SYSADMIN", active: true },
        orderBy: { name: "asc" },
      });
      const workerIds = projectActors.includes(actor.role) ? (await db.caseReferral.findMany({
        where: referralScope(actor), select: { followById: true }, distinct: ["followById"],
      })).map(row => row.followById) : [];
      const [programs, workers, permissions] = await Promise.all([
        db.program.findMany({ select: { id: true, unit: { select: { name: true } }, fields: { orderBy: { name: "asc" } } }, orderBy: { unit: { name: "asc" } } }),
        canManage || actor.role === "SYSADMIN" ? db.user.findMany({ where: { role: "CASE_MANAGER", active: true }, select: { ...actorView, ...(actor.role === "SYSADMIN" && { caseAccess: true }) }, orderBy: { name: "asc" } }) : workerIds.length ? db.user.findMany({ where: { id: { in: workerIds } }, select: actorView, orderBy: { name: "asc" } }) : [],
        canManage ? access(actor) : null,
      ]);
      return { projects, programs, workers, permissions };
    });
  route(router, "get", "/cases", { tags, summary: "Assigned case files", roles: caseManagers, query: filters }, async ({ actor, query }) => {
    const where: Prisma.CaseFileWhereInput = { ...caseScope(actor), code: query.search ? { contains: query.search, mode: "insensitive" } : undefined,
      region: query.region ? { equals: query.region, mode: "insensitive" } : undefined };
    const [items, count] = await db.$transaction([
      db.caseFile.findMany({ where, select: listSelect, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: pageSize, skip: skip(query) }),
      db.caseFile.count({ where }),
    ]);
    return pageResult(items, count, query);
  });
  route(router, "get", "/case-duplicates", { tags, summary: "Potential duplicates for human review", roles: caseManagers,
    query: z.object({ title: short.optional(), contact: short.optional(), person: short.optional() }),
  }, async ({ actor, query }) => {
    const matches: Prisma.CaseFileWhereInput[] = [];
    if (query.contact) check((await access(actor))?.notes, "CASE_NOTES", "بيانات الاتصال تحتاج صلاحية.", 403);
    if (query.title) matches.push({ title: { equals: query.title, mode: "insensitive" } });
    if (query.person) matches.push({ members: { some: { person: { name: { equals: query.person, mode: "insensitive" } } } } });
    if (query.contact) matches.push({ contact: query.contact });
    if (!matches.length) return { items: [] };
    const items = await db.caseFile.findMany({
      where: { ...caseScope(actor), OR: matches }, select: listSelect, orderBy: { createdAt: "desc" }, take: 20,
    });
    return { items };
  });
  route(router, "post", "/cases", { tags, summary: "Register one file with a stable case code", roles: caseManagers, body: create },
    ({ actor, body }) => db.$transaction(async tx => {
      if (body.contact) check((await access(actor, tx))?.notes, "CASE_NOTES", "بيانات الاتصال تحتاج صلاحية.", 403);
      const existing = body.existingCaseId ? await ownedCase(tx, actor, body.existingCaseId, true) : null;
      check(existing ? existing.kind === body.kind && body.members.length === 0
        : body.kind === "HOUSEHOLD" || body.members.length === 1, "CASE_MEMBERS", "راجع الأفراد ونوع ملف الحالة.", 422);
      const householdId = existing?.householdId ?? (body.kind === "HOUSEHOLD" ? (await tx.beneficiaryHousehold.create({ data: {} })).id : null);
      const row = await tx.caseFile.create({
        data: { kind: body.kind, title: body.title, region: body.region, contact: body.contact, householdId,
          assigneeId: actor.id, createdById: actor.id }, select: listSelect,
      });
      if (existing) {
        const members = await tx.caseMember.findMany({ where: { caseId: existing.id }, select: { personId: true, relationship: true } });
        await tx.caseMember.createMany({ data: members.map(entry => ({ ...entry, caseId: row.id })) });
      } else for (const entry of body.members) await registerMember(tx, row.id, householdId, entry);
      await audit(tx, actor.id, "CASE_FILE", row.id, "CASE_REGISTERED", undefined, existing ? { existingCaseId: existing.id } : undefined);
      return row;
    }));
  route(router, "get", "/cases/:id", { tags, summary: "Scoped case, intervention and timeline", roles: caseManagers }, async ({ id: caseId, actor }) =>
    db.$transaction(async tx => {
      const grant = await access(actor, tx);
      const row = found(await tx.caseFile.findFirst({
        where: { id: caseId, ...caseScope(actor) },
        select: { ...listSelect, researchedOn: true, researcher: { select: actorView }, needs: true, priorityReason: true, plan: true,
          ...(grant?.notes && { contact: true, sensitiveNotes: true }),
          members: { select: { relationship: true, person: { select: actorView } }, orderBy: { person: { name: "asc" } } },
          referrals: { select: { ...referralView, case: false, personId: true, reason: true, previousId: true, previousResult: true,
            followBy: { select: actorView }, deliveries: { select: { id: true, personId: true, deliveredOn: true, service: true, quantity: true,
              unit: true, result: true, expense: { select: { id: true, number: true } }, recordedBy: { select: actorView },
              ...(grant?.attachments && { evidenceId: true }) }, orderBy: { deliveredOn: "asc" } } }, orderBy: { referredOn: "asc" } },
          followups: { include: { recordedBy: { select: actorView }, nextOwner: { select: actorView } },
            orderBy: [{ happenedOn: "desc" }, { recordedAt: "desc" }, { id: "desc" }] },
        },
      }));
      const [events, attachments, followupFiles] = await Promise.all([
        tx.auditEvent.findMany({ where: { kind: "CASE_FILE", recordId: caseId }, include: { actor: { select: actorView } }, orderBy: { number: "asc" } }),
        grant?.attachments ? tx.attachment.findMany({ where: { OR: [{ kind: "CASE_FILE", recordId: caseId },
          { kind: "CASE_REFERRAL", recordId: { in: row.referrals.map(referral => referral.id) } }] },
          select: { id: true, filename: true, bytes: true }, orderBy: { createdAt: "asc" } }) : [],
        grant?.attachments ? tx.attachment.findMany({ where: { kind: "CASE_FOLLOWUP", recordId: { in: row.followups.map(item => item.id) } },
          select: { id: true, filename: true, bytes: true, recordId: true }, orderBy: { createdAt: "asc" } }) : [],
      ]);
      return { ...row, events, attachments, followups: row.followups.map(item => ({
        ...item, attachments: followupFiles.filter(file => file.recordId === item.id),
      })), access: { notes: !!grant?.notes, attachments: !!grant?.attachments } };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead }));
  route(router, "patch", "/cases/:id", { tags, summary: "Update field research and intervention plan", roles: caseManagers, body: edit },
    ({ actor, id: caseId, body }) => db.$transaction(async tx => {
      const row = await ownedCase(tx, actor, caseId, true);
      check(row.status !== "CLOSED", "CASE_CLOSED", "أعد فتح الملف قبل تعديله.");
      if (body.researchedOn) dateNotFuture(body.researchedOn);
      if (body.researcherId) await caseManager(tx, body.researcherId);
      const { researchedOn, nextOn, contact, sensitiveNotes, changeReason, ...data } = body;
      const canWriteNotes = (await access(actor, tx))?.notes;
      check(canWriteNotes || (!contact && sensitiveNotes === undefined), "CASE_NOTES", "بيانات الاتصال والملاحظات الخاصة تحتاج صلاحية.", 403);
      await tx.caseFile.update({ where: { id: caseId }, data: { ...data, researchedOn: researchedOn ? accountingDate(researchedOn) : null,
        nextOn: nextOn ? accountingDate(nextOn) : null, ...(canWriteNotes && { contact, sensitiveNotes }) } });
      await audit(tx, actor.id, "CASE_FILE", caseId, "CASE_RESEARCH_UPDATED", changeReason,
        row.plan !== body.plan ? { previousPlan: row.plan, currentPlan: body.plan } : undefined);
      return { ok: true };
    }));
  route(router, "post", "/cases/:id/members", { tags, summary: "Add a named household member", roles: caseManagers, body: member },
    ({ actor, id: caseId, body }) => db.$transaction(async tx => {
      const row = await ownedCase(tx, actor, caseId, true);
      check(row.kind === "HOUSEHOLD" && row.status !== "CLOSED", "CASE_MEMBERS", "إضافة الأفراد متاحة لملف أسري مفتوح أو مسودة.");
      const result = await registerMember(tx, caseId, row.householdId, body);
      await audit(tx, actor.id, "CASE_FILE", caseId, "CASE_MEMBER_ADDED");
      return result;
    }));
  route(router, "post", "/cases/:id/status", { tags, summary: "Open, close or reopen the same file", roles: caseManagers,
    body: z.object({ status: z.enum(["OPEN", "CLOSED"]), reason: note }),
  }, ({ actor, id: caseId, body }) => db.$transaction(async tx => {
    const row = await ownedCase(tx, actor, caseId, true);
    check((row.status === "OPEN" && body.status === "CLOSED") || (row.status !== "OPEN" && body.status === "OPEN"),
      "CASE_STATE", "الانتقال بين حالتي الملف غير متاح.");
    if (body.status === "OPEN") check(row.researchedOn && row.researcherId && row.needs, "CASE_RESEARCH", "أكمل تاريخ البحث والباحث والاحتياج لفتح الملف.", 422);
    else check(!await tx.caseReferral.count({ where: { caseId, state: { in: ["PENDING", "ACCEPTED"] } } }),
      "CASE_PENDING_REFERRALS", "تابع الإحالات المنتظرة قبل إغلاق الملف.");
    await tx.caseFile.update({ where: { id: caseId }, data: { status: body.status } });
    await audit(tx, actor.id, "CASE_FILE", caseId, body.status === "OPEN" ? "CASE_OPENED" : "CASE_CLOSED", body.reason);
    return { ok: true };
  }));
  route(router, "post", "/cases/:id/assignment", { tags, summary: "Assign case follow-up to another case worker", roles: caseManagers,
    body: z.object({ assigneeId: id, reason: note }),
  }, ({ actor, id: caseId, body }) => db.$transaction(async tx => {
    await ownedCase(tx, actor, caseId, true);
    const assignee = await caseManager(tx, body.assigneeId);
    await tx.caseFile.update({ where: { id: caseId }, data: { assigneeId: assignee.id } });
    await audit(tx, actor.id, "CASE_FILE", caseId, "CASE_ASSIGNED", body.reason, { assignee: assignee.name });
    return { ok: true };
  }));
  route(router, "post", "/cases/:id/referrals", { tags, summary: "Refer to a project or record a transition", roles: caseManagers, body: referralInput },
    ({ actor, id: caseId, body }) => db.$transaction(async tx => {
      const file = await ownedCase(tx, actor, caseId, true);
      openCase(file);
      await caseManager(tx, body.followById);
      dateNotFuture(body.referredOn);
      check(body.dueOn >= body.referredOn, "REFERRAL_DATES", "موعد المتابعة يسبق الإحالة.", 422);
      if (body.personId) found(await tx.caseMember.findUnique({ where: { caseId_personId: { caseId, personId: body.personId } } }));
      else check(file.kind === "HOUSEHOLD", "REFERRAL_PERSON", "اختر الفرد المقصود بالإحالة.", 422);
      const project = found(await tx.project.findFirst({ where: { id: body.projectId, active: true }, include: { programField: true } }));
      check(project.programField, "PROJECT_REVIEW", "يجب مراجعة مجال المشروع قبل الإحالة إليه.", 422);
      if (body.previousId) {
        const previous = found(await tx.caseReferral.findFirst({ where: { id: body.previousId, caseId }, include: { field: true } }));
        check(previous.state === "DELIVERED" && previous.field.programId !== project.programField.programId &&
          previous.personId === (body.personId ?? null) && body.previousResult,
        "REFERRAL_TRANSITION", "الانتقال يتطلب خدمة منفذة ونتيجة مرحلة سابقة وبرنامجًا مختلفًا للمستفيد نفسه.");
        check(!await tx.caseDelivery.count({ where: { referralId: previous.id, deliveredOn: { gt: accountingDate(body.referredOn) } } }),
          "REFERRAL_TRANSITION_DATE", "تاريخ الانتقال يسبق خدمة من المرحلة السابقة.", 422);
        await tx.caseReferral.update({ where: { id: previous.id }, data: { state: "TRANSITIONED" } });
      } else check(!body.previousResult, "REFERRAL_TRANSITION", "اختر المرحلة السابقة قبل تسجيل نتيجتها.", 422);
      const row = await tx.caseReferral.create({ data: { ...body, caseId, fieldId: project.programField.id,
        referredOn: accountingDate(body.referredOn), dueOn: accountingDate(body.dueOn) }, select: { id: true } });
      await audit(tx, actor.id, "CASE_FILE", caseId, body.previousId ? "CASE_TRANSITION" : "CASE_REFERRAL_CREATED", body.reason, { referralId: row.id, project: project.name });
      return row;
    }));
  route(router, "get", "/case-referrals", { tags, summary: "In-scope project referrals without private case notes", roles: projectActors, query: filters },
    async ({ actor, query }) => {
      const where: Prisma.CaseReferralWhereInput = { AND: [referralScope(actor), { state: query.state, case: {
        region: query.region ? { equals: query.region, mode: "insensitive" } : undefined,
        code: query.search ? { contains: query.search, mode: "insensitive" } : undefined,
      } }] };
      const [items, count] = await db.$transaction([
        db.caseReferral.findMany({ where, select: referralView, orderBy: [{ dueOn: "asc" }, { id: "asc" }], skip: skip(query), take: pageSize }),
        db.caseReferral.count({ where }),
      ]);
      return pageResult(items, count, query);
    });
  route(router, "get", "/case-referrals/:id", { tags, summary: "Minimum data for delivering the assigned referral", roles: projectActors },
    async ({ actor, id: referralId }) => {
      const canDeliver = actor.role === "PROJECT_LEAD";
      const row = found(await db.caseReferral.findFirst({
        where: { id: referralId, ...referralScope(actor) },
        select: { ...referralView, deliveries: { select: { id: true, deliveredOn: true, service: true, unit: true, quantity: true, result: true, personId: canDeliver,
          recordedBy: { select: actorView }, expense: { select: { id: true, number: true } } }, orderBy: { deliveredOn: "asc" } },
          ...(canDeliver && { personId: true, caseId: true }),
        },
      }));
      const [eligiblePeople, attachments, expenses, services] = canDeliver ? await Promise.all([
        db.caseMember.findMany({ where: { caseId: row.caseId, ...(row.personId && { personId: row.personId }) }, select: { person: { select: actorView } } }),
        db.attachment.findMany({ where: { kind: "CASE_REFERRAL", recordId: referralId }, select: { id: true, filename: true, bytes: true } }),
        db.expense.findMany({ where: { projectId: row.project.id, status: "APPROVED" }, select: { id: true, number: true }, orderBy: { number: "desc" }, take: 100 }),
        projectServices(db, row.project.id, row.field.program.id),
      ]) : [[], [], [], []];
      return { id: row.id, state: row.state, referredOn: row.referredOn, dueOn: row.dueOn, instructions: row.instructions,
        returnReason: row.returnReason, project: row.project, field: row.field, followBy: row.followBy, case: row.case, deliveries: row.deliveries, eligiblePeople: eligiblePeople.map(entry => entry.person), attachments, expenses, services, canDeliver };
    });
  route(router, "post", "/case-referrals/:id/review", { tags, summary: "Accept or return a project referral", roles: ["PROJECT_LEAD"],
    body: z.object({ decision: z.enum(["ACCEPTED", "RETURNED"]), reason: note.optional() }),
  }, ({ actor, body, id: referralId }) => db.$transaction(async tx => {
    const row = await lockReferral(tx, actor, referralId);
    openCase(row.case);
    check(row.state === "PENDING", "REFERRAL_STATE", "الإحالة ليست بانتظار قرار.");
    check(body.decision !== "RETURNED" || body.reason, "REFERRAL_RETURN_REASON", "اذكر سبب إعادة الإحالة.", 422);
    await tx.caseReferral.update({ where: { id: referralId }, data: { state: body.decision, returnReason: body.decision === "RETURNED" ? body.reason : null } });
    await audit(tx, actor.id, "CASE_FILE", row.caseId, "CASE_REFERRAL_" + body.decision, body.reason, { referralId });
    return { ok: true };
  }));
  route(router, "post", "/case-referrals/:id/deliveries", { tags, summary: "Record a real service once, without posting to the ledger",
    roles: ["PROJECT_LEAD"], body: deliveryInput, idempotent: true,
  }, async ({ req, actor, body, id: referralId }) => {
    found(await db.caseReferral.findFirst({ where: { id: referralId, ...referralScope(actor) }, select: { id: true } }));
    return idempotentAction(req, actor, "case-delivery:" + referralId, body, async tx => {
      const row = await lockReferral(tx, actor, referralId);
      openCase(row.case);
      check(row.state === "ACCEPTED" || row.state === "DELIVERED", "REFERRAL_STATE", "تسجيل الخدمة متاح بعد قبول الإحالة.");
      dateNotFuture(body.deliveredOn);
      check(accountingDate(body.deliveredOn) >= row.referredOn, "DELIVERY_DATE", "تاريخ التسليم يسبق الإحالة.", 422);
      check(!row.personId || body.personId === row.personId, "DELIVERY_PERSON", "سجّل الخدمة للفرد المحال.", 422);
      if (body.personId) found(await tx.caseMember.findUnique({ where: { caseId_personId: { caseId: row.caseId, personId: body.personId } } }));
      else check(row.case.kind === "HOUSEHOLD", "DELIVERY_PERSON", "حدد المستفيد الفعلي.", 422);
      if (body.expenseId) found(await tx.expense.findFirst({ where: { id: body.expenseId, projectId: row.projectId, status: "APPROVED" } }));
      if (body.evidenceId) found(await tx.attachment.findFirst({ where: { id: body.evidenceId, kind: "CASE_REFERRAL", recordId: referralId } }));
      let { service, unit } = body;
      if (body.serviceTypeId) {
        // Serialize against disabling the catalog entry during recording.
        await tx.$queryRaw`SELECT id FROM "ServiceType" WHERE id = ${body.serviceTypeId} FOR UPDATE`;
        const entry = found((await projectServices(tx, row.projectId, row.field.programId)).find(entry => entry.id === body.serviceTypeId));
        service = entry.name;
        unit = entry.unit;
      } else {
        check(service && unit, "SERVICE_REQUIRED", "اختر نوع الخدمة أو أدخل اسمها ووحدتها.", 422);
        check(!await tx.serviceType.findFirst({ where: { name: { equals: service, mode: "insensitive" } }, select: { id: true } }),
          "SERVICE_CATALOG", "اختر نوع الخدمة النشط من الدليل.", 422);
      }
      const delivery = await tx.caseDelivery.create({ data: { ...body, service, unit, referralId, deliveredOn: accountingDate(body.deliveredOn), recordedById: actor.id }, select: { id: true } });
      if (row.state !== "DELIVERED") await tx.caseReferral.update({ where: { id: referralId }, data: { state: "DELIVERED" } });
      await audit(tx, actor.id, "CASE_FILE", row.caseId, "CASE_SERVICE_DELIVERED", undefined, { referralId, deliveryId: delivery.id });
      return delivery;
    });
  });
  route(router, "post", "/cases/:id/followups", { tags, summary: "Document a follow-up independently of delivery", roles: caseManagers, body: followupInput },
    ({ actor, id, body }) => db.$transaction(tx => recordFollowup(tx, actor, id, body)));
  route(router, "post", "/cases/:id/followups-with-attachment", { tags, summary: "Record a follow-up and its private attachment together",
    roles: caseManagers, multipart: "details",
  }, async ({ req, res, actor, id }) => {
    await caseAttachmentAccess(db, actor, "CASE_FILE", id, false);
    return withUploadedFile(req, res, file => {
      let details: unknown;
      try { details = JSON.parse(req.body?.details); }
      catch { check(false, "FOLLOWUP_DETAILS", "راجع بيانات المتابعة.", 422); }
      const body = followupInput.parse(details);
      return db.$transaction(tx => recordFollowup(tx, actor, id, body, file));
    }, true);
  });
  route(router, "get", "/case-financial-links/:id", { tags, summary: "Count services linked to authorized expense", roles: financeReaders },
    async ({ actor, id: expenseId }) => {
      found(await db.expense.findFirst({ where: { AND: [{ id: expenseId }, expenseScope(actor)] }, select: { id: true } }));
      return { deliveries: await db.caseDelivery.count({ where: { expenseId } }) };
    });
}
