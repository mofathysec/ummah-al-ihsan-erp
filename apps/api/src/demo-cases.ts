import { db } from "./db.js";
import { storyId } from "./demo-story-data.js";
import { audit } from "./modules/audit/service.js";
import { accountingDate, cairoDate } from "./validation.js";

const departments = {
  "الإدارة التنفيذية": "executive", "تنمية الموارد": "fundraising", المالية: "finance", "الموارد البشرية": "hr",
  العمليات: "operations", "العمليات والبرامج": "operations", "البرامج المجتمعية": "community",
};
const affiliation = {
  "sysadmin.dev": "enterprise-applications", "director.dev": "executive", "accountant.dev": "accounts", "financelead.dev": "finance",
  "auditor.dev": "internal-audit", "fundraiser.dev": "donor-affairs", "hr.dev": "hr", "cases.dev": "cases",
  "operations.dev": "operations", "projectlead.dev": "operations", "employee.dev": "operations",
};
const storyFields = {
  kitchen: "relief-kitchen", well: "relief-water", school: "education-support", baskets: "relief-aid", clinic: "health-convoys",
  winter: "relief-clothing", weddings: "community-family", homes: "relief-housing", supplies: "education-support", emergency: "relief-emergency",
  glasses: "health-support", learning: "education-support", ramps: "community-inclusion", transport: "health-support",
  skills: "empowerment-employment", filters: "relief-water", garden: "community-environment", reading: "education-youth",
};
export const demoCaseCode = "CASE-2026-000001";
const dataset = "operations-cases-v1";

export async function seedCaseDemo() {
  await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT 1::int FROM pg_advisory_xact_lock(20261209, 1)`;
    if (await tx.demoDataset.findUnique({ where: { key: dataset } })) return;
    for (const [name, organizationUnitId] of Object.entries(departments)) {
      await tx.department.updateMany({ where: { name, organizationUnitId: null }, data: { organizationUnitId } });
    }
    for (const [username, organizationUnitId] of Object.entries(affiliation)) {
      await tx.user.updateMany({ where: { username, demo: true, organizationUnitId: null }, data: { organizationUnitId } });
    }
    const handler = await tx.user.findUniqueOrThrow({ where: { username: "cases.dev", demo: true } });
    const lead = await tx.user.findUniqueOrThrow({ where: { username: "projectlead.dev", demo: true } });
    const operations = await tx.user.findUniqueOrThrow({ where: { username: "operations.dev", demo: true } });
    await tx.caseAccess.upsert({ where: { userId: handler.id }, update: {},
      create: { userId: handler.id, notes: true, attachments: true, exportPersonal: true } });
    for (const [key, field] of Object.entries(storyFields)) {
      await tx.project.updateMany({ where: { id: storyId("project-" + key), programFieldId: null }, data: { programFieldId: field } });
    }
    await tx.project.updateMany({ where: { name: "دعم التعليم", programFieldId: null }, data: { programFieldId: "education-support" } });
    await tx.project.updateMany({ where: { id: storyId("project-skills"), caseLeadId: null }, data: { caseLeadId: lead.id } });

    const day = (offset: number) => new Date(accountingDate(cairoDate()).getTime() + offset * 86_400_000);
    const household = await tx.beneficiaryHousehold.create({ data: { id: storyId(dataset + "-household") } });
    const file = await tx.caseFile.create({ data: {
      id: storyId(dataset), code: demoCaseCode, kind: "HOUSEHOLD", status: "OPEN",
      title: "أسرة النور التجريبية", region: "حي النور التجريبي", householdId: household.id,
      researchedOn: day(-12), researcherId: handler.id, assigneeId: handler.id, createdById: handler.id,
      needs: "دعم غذائي مؤقت، استمرار الابن في المدرسة، وتقييم مهارات الأم للعمل.", priority: "HIGH",
      priorityReason: "دخل الأسرة غير منتظم وفق البحث التجريبي.",
      plan: "وجبات أولية ودعم تعليمي ثم تدريب الأم ومتابعة فرص التوظيف.",
      nextStep: "متابعة قبول الأم في التدريب وجدولة الجلسة الأولى", nextOn: day(3),
    } });
    const mother = await tx.beneficiaryPerson.create({ data: { name: "أمينة سالم · تجريبي", householdId: household.id } });
    const son = await tx.beneficiaryPerson.create({ data: { name: "عمر سالم · تجريبي", householdId: household.id } });
    await tx.caseMember.createMany({ data: [
      { caseId: file.id, personId: mother.id, relationship: "الأم" }, { caseId: file.id, personId: son.id, relationship: "الابن" },
    ] });
    await audit(tx, handler.id, "CASE_FILE", file.id, "CASE_REGISTERED", "سيناريو خيالي للتدريب.");
    const refer = (key: keyof typeof storyFields, personId: string, state: "DELIVERED" | "ACCEPTED", when: number, reason: string) =>
      tx.caseReferral.create({ data: { id: storyId(dataset + "-" + key), caseId: file.id, personId, state, reason,
        instructions: "نسّق موعد تقديم الخدمة عبر إدارة الحالات.", followById: handler.id,
        projectId: storyId("project-" + key), fieldId: storyFields[key], referredOn: day(when), dueOn: day(5) } });
    const kitchen = await refer("kitchen", mother.id, "DELIVERED", -10, "دعم غذائي أولي للأم.");
    const school = await refer("school", son.id, "DELIVERED", -8, "دعم استمرار الابن في الدراسة.");
    const skills = await refer("skills", mother.id, "ACCEPTED", -3, "تأهيل الأم للعودة للعمل.");
    for (const record of [kitchen, school, skills]) {
      await audit(tx, handler.id, "CASE_FILE", file.id, "CASE_REFERRAL_CREATED", record.reason, { referralId: record.id });
      await audit(tx, lead.id, "CASE_FILE", file.id, "CASE_REFERRAL_ACCEPTED", undefined, { referralId: record.id });
    }
    for (const [record, personId, offset, service, unit] of [
      [kitchen, mother.id, -9, "وجبة ساخنة", "وجبة"], [kitchen, mother.id, -7, "وجبة ساخنة", "وجبة"],
      [school, son.id, -6, "دعم تعليمي", "جلسة"],
    ] as const) {
      const delivery = await tx.caseDelivery.create({ data: { referralId: record.id, personId, deliveredOn: day(offset),
        service, unit, quantity: "1", result: "تم تقديم الخدمة في الموعد", recordedById: lead.id } });
      await audit(tx, lead.id, "CASE_FILE", file.id, "CASE_SERVICE_DELIVERED", undefined, { referralId: record.id, deliveryId: delivery.id });
    }
    await tx.communityEstimate.create({ data: {
      projectId: storyId("project-well"), fieldId: "relief-water", region: "قرية ناليرا التجريبية",
      periodFrom: day(-20), periodTo: day(20), people: 280, source: "حصر ميداني تجريبي للأسر المتوقّع استخدامها لنقطة المياه.",
      recordedById: operations.id,
    } });
    await tx.demoDataset.create({ data: { key: dataset, version: 1 } });
  }, { timeout: 20000 });
}
