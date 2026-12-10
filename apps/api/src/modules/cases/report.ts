import { Prisma, ReferralState } from "@prisma/client";
import type { Response, Router } from "express";
import { z } from "zod";
import { db, decimal } from "../../db.js";
import { check, found } from "../../errors.js";
import { route } from "../../http.js";
import { accountingDate, cairoDate, date, id, short, pageSize } from "../../validation.js";
import { audit } from "../audit/service.js";
import type { Actor } from "../identity/security.js";
import { access, caseScope, projectActors, projectScope, referralScope, reportActors } from "./access.js";

const tags = ["Beneficiary reporting"];
const queryInput = z.object({
  from: date.optional(), to: date.optional(), program: short.optional(), projectId: id.optional(),
  search: short.optional(), region: short.optional(), assigneeId: id.optional(), state: z.enum(ReferralState).optional(),
  page: z.coerce.number().int().min(1).max(10000).optional(),
});
type ReportQuery = z.infer<typeof queryInput>;
const definitions = {
  registered: "ملفات سُجّلت في الفترة. فلاتر البرنامج والمشروع والمتابع وحالة الإحالة تطبّق على إحالات لها صلة بالفترة.",
  servedCases: "ملفات ورد فيها تقديم خدمة فعلي خلال الفترة.",
  households: "أسر مسجلة ذات معرف فريد تلقت خدمة مباشرة أو تلقاها فرد منها خلال الفترة.",
  people: "أشخاص مسجلون بمعرف فريد تلقوا خدمة خلال الفترة. خدمة الأسرة بلا فرد محدد لا تُنسب إلى أفرادها.",
  deliveries: "عمليات تقديم خدمة مؤرخة داخل الفترة. تُعرض الكميات منفصلة حسب الوحدة.",
  referrals: "إحالات بدأت خلال الفترة حسب حالتها الحالية. المنتظرة هي المرسلة أو المقبولة بلا تنفيذ، والمتأخرة تجاوز موعدها نهاية الفترة أو اليوم، أيهما أسبق.",
  transitions: "إحالات إلى برنامج جديد بتاريخ داخل الفترة ومرتبطة بمرحلة سابقة.",
  empowermentServed: "أفراد تلقوا خدمة فعلية في برنامج التمكين خلال الفترة.",
  empowermentAchieved: "أفراد لهم متابعة موثقة بتوظيف أو عمل مستقل بتاريخ داخل الفترة، بعد تقديم خدمة التمكين.",
  estimates: "تقديرات تتداخل فترتها مع الفترة المختارة. كل تقدير يُعرض بمصدره وفترته ولا يدخل في أعداد المستفيدين المسجلين.",
};
const referralMeta = {
  id: true, state: true, dueOn: true, referredOn: true, previousId: true, personId: true,
  project: { select: { id: true, name: true } },
  field: { select: { program: { select: { id: true, unit: { select: { name: true } } } } } },
  case: { select: { id: true, code: true, householdId: true, region: true } },
} satisfies Prisma.CaseReferralSelect;
type Referral = Prisma.CaseReferralGetPayload<{ select: typeof referralMeta }>;
const localDay = (day: Date) => day.toISOString().slice(0, 10);
const distinct = (values: (string | null)[]) => new Set(values.filter(value => value !== null)).size;

function period(query: ReportQuery) {
  const today = cairoDate();
  const from = query.from ?? today.slice(0, 4) + "-01-01";
  const to = query.to ?? today;
  const start = accountingDate(from);
  const end = accountingDate(to);
  check(from <= to && end.getTime() - start.getTime() <= 366 * 86_400_000,
    "CASE_REPORT_PERIOD", "اختر فترة مرتبة لا تتجاوز ٣٦٧ يومًا.", 422);
  return { from, to, start, end, deadline: accountingDate(to < today ? to : today) };
}
function matching(actor: Actor, query: ReportQuery) {
  const scoped = actor.role === "CASE_MANAGER" || projectActors.includes(actor.role);
  check(scoped || !(query.search || query.region || query.assigneeId), "CASE_REPORT_SCOPE", "هذا الحساب يعرض مؤشرات مجمعة فقط.", 403);
  const file: Prisma.CaseFileWhereInput = {
    ...(actor.role === "CASE_MANAGER" ? caseScope(actor) : {}),
    code: query.search && { contains: query.search, mode: "insensitive" },
    region: query.region && { equals: query.region, mode: "insensitive" },
  };
  const referral: Prisma.CaseReferralWhereInput = {
    AND: [referralScope(actor), { case: file, state: query.state, projectId: query.projectId, followById: query.assigneeId, field: { programId: query.program } }],
  };
  return { file, referral };
}

async function collect(actor: Actor, query: ReportQuery) {
  const range = period(query);
  const { file, referral } = matching(actor, query);
  const during = { gte: range.start, lte: range.end };
  const current = { referredOn: during };
  const linked = {
    AND: [referral, { OR: [current, { deliveries: { some: { deliveredOn: during } } }, { followups: { some: { happenedOn: during } } }] }],
  };
  return db.$transaction(async tx => {
    const [timestamps] = await tx.$queryRaw<{ start: Date; end: Date }[]>`
      SELECT ${range.from}::date::timestamp AT TIME ZONE 'Africa/Cairo' AS start,
        (${range.to}::date + 1)::timestamp AT TIME ZONE 'Africa/Cairo' AS "end"
    `;
    const [registered, deliveries, referrals, outcomes] = await Promise.all([
      tx.caseFile.findMany({ where: { ...file, createdAt: { gte: timestamps!.start, lt: timestamps!.end },
        ...((query.program || query.projectId || query.state || query.assigneeId || projectActors.includes(actor.role)) && { referrals: { some: linked } }) },
      select: { id: true, code: true, createdAt: true } }),
      tx.caseDelivery.findMany({ where: { deliveredOn: during, referral }, select: { id: true, personId: true, deliveredOn: true,
        quantity: true, unit: true, service: true, referral: { select: referralMeta } }, orderBy: [{ deliveredOn: "desc" }, { id: "desc" }] }),
      tx.caseReferral.findMany({ where: { AND: [referral, current] }, select: referralMeta, orderBy: [{ referredOn: "desc" }, { id: "desc" }] }),
      tx.caseFollowup.findMany({ where: { happenedOn: during, outcome: { in: ["EMPLOYED", "SELF_EMPLOYED"] }, referral },
        select: { id: true, happenedOn: true, outcome: true, referral: { select: referralMeta } }, orderBy: [{ happenedOn: "desc" }, { id: "desc" }] }),
    ]);
    const pending = referrals.filter(row => row.state === "PENDING" || row.state === "ACCEPTED");
    const overdue = pending.filter(row => row.dueOn < range.deadline);
    const transitions = referrals.filter(row => row.previousId);
    const empowerment = deliveries.filter(row => row.referral.field.program.id === "empowerment");
    const quantities = new Map<string, Prisma.Decimal>();
    const groups = new Map<string, { type: "program" | "project"; name: string; people: Set<string>; households: Set<string>; deliveries: number }>();
    for (const row of deliveries) {
      quantities.set(row.unit, (quantities.get(row.unit) ?? decimal(0)).plus(row.quantity));
      const { project, field, case: file } = row.referral;
      for (const [type, key, name] of [["program", field.program.id, field.program.unit.name], ["project", project.id, project.name]] as const) {
        const previous = groups.get(key) ?? { type, name, people: new Set<string>(), households: new Set<string>(), deliveries: 0 };
        if (row.personId) previous.people.add(row.personId);
        if (file.householdId) previous.households.add(file.householdId);
        previous.deliveries++;
        groups.set(key, previous);
      }
    }
    const indicators = {
      registered: registered.length, servedCases: distinct(deliveries.map(row => row.referral.case.id)),
      households: distinct(deliveries.map(row => row.referral.case.householdId)), people: distinct(deliveries.map(row => row.personId)),
      deliveries: deliveries.length, pending: pending.length, overdue: overdue.length, pendingCases: distinct(pending.map(row => row.case.id)),
      overdueCases: distinct(overdue.map(row => row.case.id)), transitions: transitions.length,
      empowermentServed: distinct(empowerment.map(row => row.personId)),
      empowermentAchieved: distinct(outcomes.map(row => row.referral?.personId ?? null)),
    };
    return {
      from: range.from, to: range.to, deadline: localDay(range.deadline), definitions, indicators,
      quantities: [...quantities].map(([unit, quantity]) => ({ unit, quantity })),
      byState: Object.values(ReferralState).map(state => ({ state, count: referrals.filter(row => row.state === state).length })),
      groups: [...groups].map(([id, row]) => ({ id, type: row.type, name: row.name, people: row.people.size, households: row.households.size, deliveries: row.deliveries })),
      registered, deliveries, referrals, outcomes, pending, overdue, transitions,
    };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 20000 });
}
type Report = Awaited<ReturnType<typeof collect>>;

function traces(report: Report, actor: Actor, metric: string) {
  const referral = (row: Referral) => ({ id: row.id, code: row.case.code,
    caseId: actor.role === "CASE_MANAGER" ? row.case.id : undefined,
    project: row.project.name, program: row.field.program.unit.name, date: localDay(row.referredOn), state: row.state });
  const delivery = (row: Report["deliveries"][number]) => ({ ...referral(row.referral), deliveryId: row.id,
    date: localDay(row.deliveredOn), service: row.service, unit: row.unit, quantity: row.quantity,
    ...(actor.role === "CASE_MANAGER" && { personId: row.personId, householdId: row.referral.case.householdId }) });
  switch (metric) {
    case "registered": return report.registered.filter(() => actor.role === "CASE_MANAGER")
      .map(row => ({ code: row.code, caseId: row.id, date: localDay(row.createdAt) }));
    case "referrals": return report.referrals.map(referral);
    case "pending": return report.pending.map(referral);
    case "overdue": return report.overdue.map(referral);
    case "transitions": return report.transitions.map(referral);
    case "empowermentAchieved": return report.outcomes.flatMap(row => row.referral ? [{ ...referral(row.referral), date: localDay(row.happenedOn), outcome: row.outcome }] : []);
    case "empowermentServed": return report.deliveries.filter(row => row.referral.field.program.id === "empowerment").map(delivery);
    default: return report.deliveries.filter(row => (metric !== "households" || row.referral.case.householdId) && (metric !== "people" || row.personId)).map(delivery);
  }
}
const metricInput = z.enum(["registered", "referrals", "pending", "overdue", "transitions", "empowermentAchieved",
  "empowermentServed", "deliveries", "people", "households", "servedCases", "pendingCases", "overdueCases"]);
function csv(res: Response, filename: string, rows: unknown[][]) {
  const data = rows.map(row => row.map(value => {
    const cell = String(value ?? "");
    return '"' + (/^\s*[=+\-@\t\r\n]/.test(cell) ? "'" : "") + cell.replaceAll('"', '""') + '"';
  }).join(",")).join("\r\n");
  res.attachment(filename).type("text/csv").send("\uFEFF" + data);
}
async function estimates(actor: Actor, query: ReportQuery) {
  const range = period(query);
  matching(actor, query);
  check(!query.search && !query.assigneeId && !query.state, "CASE_ESTIMATE_FILTER", "تصفية التقدير المجتمعي مستقلة عن ملفات الحالات والإحالات.", 422);
  const items = await db.communityEstimate.findMany({ where: {
    field: { programId: query.program }, projectId: query.projectId, periodFrom: { lte: range.end }, periodTo: { gte: range.start },
    ...(projectActors.includes(actor.role) && { project: projectScope(actor) }),
    ...(query.region && { region: { equals: query.region, mode: "insensitive" } }),
  }, include: { project: { select: { id: true, name: true } }, field: { select: { name: true, program: { select: { unit: { select: { name: true } } } } } } },
  orderBy: [{ periodFrom: "desc" }, { id: "desc" }] });
  return { from: range.from, to: range.to, definition: definitions.estimates, items };
}

export function caseReportRoutes(router: Router) {
  route(router, "get", "/case-reports", { tags, summary: "Deduplicated beneficiary indicators", roles: reportActors, query: queryInput }, async ({ actor, query }) => {
    const { from, to, deadline, definitions, indicators, quantities, byState, groups } = await collect(actor, query);
    return { from, to, deadline, definitions, indicators, quantities, byState, groups };
  });
  route(router, "get", "/case-report-trace", { tags, summary: "Trace indicators to authorized record references",
    roles: ["CASE_MANAGER", ...projectActors], query: queryInput.extend({ metric: metricInput }) }, async ({ actor, query }) => {
    const items = traces(await collect(actor, query), actor, query.metric);
    const page = query.page ?? 1;
    return { items: items.slice((page - 1) * pageSize, page * pageSize), count: items.length, page, pageSize };
  });
  route(router, "get", "/case-report.csv", { tags, summary: "Export audited beneficiary indicators or authorized personal details",
    roles: reportActors, query: queryInput.extend({ details: z.enum(["1"]).optional() }), download: "text/csv" }, async ({ actor, query, res }) => {
    if (query.details) check(actor.role === "CASE_MANAGER" && (await access(actor))?.exportPersonal,
      "CASE_EXPORT_PERMISSION", "تنزيل التفاصيل الشخصية يحتاج صلاحية مستقلة.", 403);
    const report = await collect(actor, query);
    await audit(db, actor.id, "CASE_REPORT", actor.id, query.details ? "CASE_PERSONAL_EXPORTED" : "CASE_SUMMARY_EXPORTED",
      undefined, { ...query, from: report.from, to: report.to });
    const header = [["من", report.from, "إلى", report.to, "موعد قياس التأخير", report.deadline]];
    if (query.details) {
      const personIds = [...new Set(report.deliveries.flatMap(row => row.personId ? [row.personId] : []))];
      const people = await db.beneficiaryPerson.findMany({ where: { id: { in: personIds } }, select: { id: true, name: true } });
      const names = new Map(people.map(person => [person.id, person.name]));
      return csv(res, "case-services.csv", [...header, ["كود الحالة", "المستفيد", "المنطقة", "البرنامج", "المشروع", "التاريخ", "الخدمة", "الكمية", "الوحدة"],
        ...report.deliveries.map(row => [row.referral.case.code, row.personId ? names.get(row.personId) : "الأسرة", row.referral.case.region,
          row.referral.field.program.unit.name, row.referral.project.name, localDay(row.deliveredOn), row.service, row.quantity, row.unit])]);
    }
    const label: Record<keyof Report["indicators"], string> = {
      registered: "الحالات المسجلة", servedCases: "الحالات التي تلقت خدمة", households: "الأسر الفريدة", people: "الأفراد الفريدون",
      deliveries: "عمليات تقديم الخدمة", pending: "إحالات منتظرة", overdue: "إحالات متأخرة", pendingCases: "حالات منتظرة",
      overdueCases: "حالات متأخرة", transitions: "الانتقالات", empowermentServed: "أفراد تلقوا خدمة تمكين", empowermentAchieved: "أفراد تحقق تمكينهم",
    };
    const stateLabel: Record<ReferralState, string> = { PENDING: "مرسلة", ACCEPTED: "مقبولة", RETURNED: "معادة", DELIVERED: "منفذة", TRANSITIONED: "منتقلة" };
    csv(res, "case-indicators.csv", [...header, ["المؤشر", "العدد", "التعريف"],
      ...Object.entries(report.indicators).map(([key, value]) => [label[key as keyof typeof label], value,
        definitions[key as keyof typeof definitions] ?? definitions.referrals]),
      ["حالة الإحالة", "العدد"], ...report.byState.map(row => [stateLabel[row.state], row.count]),
      ["وحدة الخدمة", "الكمية"], ...report.quantities.map(row => [row.unit, row.quantity]),
      ["البرنامج أو المشروع", "الأفراد الفريدون", "الأسر الفريدة", "عمليات تقديم الخدمة"],
      ...report.groups.map(row => [row.name, row.people, row.households, row.deliveries])]);
  });
  route(router, "get", "/community-estimates", { tags, summary: "Community estimates kept outside named beneficiaries", roles: reportActors, query: queryInput },
    ({ actor, query }) => estimates(actor, query));
  route(router, "get", "/community-estimates.csv", { tags, summary: "Export audited estimates with source and period", roles: reportActors,
    query: queryInput, download: "text/csv" }, async ({ actor, query, res }) => {
    const data = await estimates(actor, query);
    await audit(db, actor.id, "CASE_REPORT", actor.id, "CASE_ESTIMATES_EXPORTED", undefined, { ...query, from: data.from, to: data.to });
    csv(res, "community-estimates.csv", [["المشروع", "البرنامج", "المنطقة", "من", "إلى", "التقدير", "المصدر"],
      ...data.items.map(row => [row.project.name, row.field.program.unit.name, row.region, localDay(row.periodFrom), localDay(row.periodTo), row.people, row.source])]);
  });
  route(router, "post", "/community-estimates", { tags, summary: "Record a documented community estimate", roles: ["OPERATIONS"],
    body: z.object({ projectId: id, region: short, from: date, to: date, people: z.number().int().positive().max(100000000), source: short }),
  }, async ({ actor, body }) => db.$transaction(async tx => {
    const range = period(body);
    const project = found(await tx.project.findFirst({ where: { id: body.projectId, active: true, ...projectScope(actor) } }));
    check(project.programFieldId, "PROJECT_REVIEW", "حدّد مجال المشروع أولًا.", 422);
    const row = await tx.communityEstimate.create({ data: { projectId: project.id, fieldId: project.programFieldId, region: body.region,
      periodFrom: range.start, periodTo: range.end, people: body.people, source: body.source, recordedById: actor.id } });
    await audit(tx, actor.id, "CASE_REPORT", row.id, "CASE_ESTIMATE_RECORDED");
    return row;
  }));
}
