import { Role } from "@prisma/client";
import type { Tx } from "./db.js";
import { accountingDate, cairoDate } from "./validation.js";

export const caseDemoUser = { username: "cases.dev", role: Role.CASE_MANAGER, label: "مسؤول إدارة الحالات وتسجيل المستفيدين", name: "ريم حمدي", alias: "cases", department: "إدارة الحالات", description: "البحث الميداني وإحالات البرامج وتقارير المستفيدين" } as const;

export const demoUsers = [
  { username: "sysadmin.dev", role: Role.SYSADMIN, label: "مسؤول النظام", name: "عمارة محمد", alias: "admin", department: "إدارة النظام", description: "إدارة الحسابات والصلاحيات وسياسات الاعتماد" },
  { username: "fundraiser.dev", role: Role.FUNDRAISER, label: "مسؤول تنمية الموارد", name: "مريم ناصر", alias: "fundraising", department: "تنمية الموارد", description: "متابعة المتبرعين والتعهدات وتسجيل التحصيل" },
  { username: "accountant.dev", role: Role.ACCOUNTANT, label: "محاسب", name: "يوسف محمود", alias: "finance", department: "المالية", description: "تأكيد التحصيلات وحجز التمويل وتسجيل الصرف" },
  { username: "financelead.dev", role: Role.FINANCE_LEAD, label: "مدير المالية", name: "هبة عادل", alias: "financelead", department: "المالية", description: "اعتماد الصرف ومتابعة التقارير والفترات المالية" },
  { username: "operations.dev", role: Role.OPERATIONS, label: "مقدم طلبات العمليات", name: "نور أحمد", alias: "ops", department: "العمليات والبرامج", description: "إنشاء طلبات الصرف ومتابعتها" },
  { username: "projectlead.dev", role: Role.PROJECT_LEAD, label: "مدير مشروع", name: "خالد حسن", alias: "projects", department: "العمليات والبرامج", description: "متابعة المشروعات واعتماد طلبات الصرف" },
  { username: "hr.dev", role: Role.HR, label: "مسؤول الموارد البشرية", name: "منى أمين", alias: "hr", department: "الموارد البشرية", description: "إدارة ملفات الموظفين ومتابعة الإجازات" },
  { username: "employee.dev", role: Role.EMPLOYEE, label: "موظف", name: "سلمى عاطف", alias: "employee", department: "العمليات والبرامج", description: "عرض الملف الوظيفي وتقديم طلبات الإجازة" },
  { username: "director.dev", role: Role.DIRECTOR, label: "المدير التنفيذي", name: "طارق سعد", alias: "director", department: "الإدارة التنفيذية", description: "متابعة المشروعات وقراءة ملخص الأرصدة" },
  { username: "auditor.dev", role: Role.AUDITOR, label: "مراجع مالي", name: "ليلى فؤاد", alias: "audit", department: "المراجعة المالية", description: "مراجعة القيود والمستندات وتتبع حركة الأموال" },
  caseDemoUser,
] as const;

export async function seedDemo(tx: Tx, hashes: Map<string, string>) {
  const users = new Map<Role, string>();
  for (const { username, role, name } of demoUsers) {
    const passwordHash = hashes.get(username);
    if (!passwordHash) throw new Error("Missing demo credential hash.");
    const row = await tx.user.create({ data: { username, role, name, passwordHash, demo: true } });
    users.set(role, row.id);
  }
  const executive = await tx.department.create({ data: { name: "الإدارة التنفيذية" } });
  const fundraising = await tx.department.create({ data: { name: "تنمية الموارد" } });
  const finance = await tx.department.create({ data: { name: "المالية" } });
  const operations = await tx.department.create({ data: { name: "العمليات والبرامج" } });
  const hr = await tx.department.create({ data: { name: "الموارد البشرية" } });
  const other = await tx.department.create({ data: { name: "البرامج المجتمعية" } });
  const education = await tx.project.create({ data: { name: "دعم التعليم", purpose: "المصروفات المدرسية والمواد التعليمية", departmentId: operations.id } });
  await tx.project.create({ data: { name: "دعم الأسر", purpose: "المساندة المجتمعية للأسر", departmentId: other.id } });
  await tx.membership.createMany({ data: [
    { userId: users.get("OPERATIONS")!, projectId: education.id },
    { userId: users.get("PROJECT_LEAD")!, projectId: education.id },
  ] });
  await tx.approvalRule.createMany({ data: [
    { userId: users.get("PROJECT_LEAD")!, projectId: education.id, limit: "10000.00" },
    { userId: users.get("FINANCE_LEAD")!, departmentId: operations.id, limit: "100000.00" },
    { userId: users.get("FINANCE_LEAD")!, departmentId: other.id, limit: "100000.00" },
  ] });
  const manager = await tx.employee.create({ data: {
    name: "خالد حسن", title: "مدير مشروع", departmentId: operations.id, userId: users.get("PROJECT_LEAD"),
  } });
  await tx.employee.createMany({ data: [
    { name: "سلمى عاطف", title: "منسقة برامج", departmentId: operations.id, userId: users.get("EMPLOYEE"), managerId: manager.id, email: "salma@example.invalid" },
    { name: "نور أحمد", title: "مسؤول العمليات", departmentId: operations.id, userId: users.get("OPERATIONS"), managerId: manager.id },
    { name: "مريم ناصر", title: "مسؤول تنمية الموارد", departmentId: fundraising.id, userId: users.get("FUNDRAISER") },
    { name: "يوسف محمود", title: "محاسب", departmentId: finance.id, userId: users.get("ACCOUNTANT") },
    { name: "هبة عادل", title: "مدير المالية", departmentId: finance.id, userId: users.get("FINANCE_LEAD") },
    { name: "منى أمين", title: "مسؤول موارد بشرية", departmentId: hr.id, userId: users.get("HR") },
    { name: "طارق سعد", title: "مدير تنفيذي", departmentId: executive.id, userId: users.get("DIRECTOR") },
    { name: "ياسمين رجب", title: "منسقة ميدانية", departmentId: other.id, email: "yasmin@example.invalid" },
  ] });
  const cash = await tx.account.create({ data: { code: "1010", name: "النقدية بالصناديق", kind: "ASSET" } });
  const bank = await tx.account.create({ data: { code: "1020", name: "الحسابات البنكية", kind: "ASSET" } });
  await tx.account.createMany({ data: [
    { code: "4010", name: "إيرادات التبرعات", kind: "INCOME" },
    { code: "5010", name: "مصروفات البرامج", kind: "EXPENSE" },
  ] });
  await tx.treasury.createMany({ data: [
    { name: "الصندوق الرئيسي", kind: "CASH", accountId: cash.id },
    { name: "الحساب البنكي المحلي", kind: "BANK", accountId: bank.id },
  ] });
  await tx.fund.createMany({ data: [{ name: "الصندوق العام" }, { name: "صندوق التعليم", restriction: "لدعم التعليم فقط" }] });
  const restricted = await tx.fund.findUniqueOrThrow({ where: { name: "صندوق التعليم" } });
  await tx.fundProject.create({ data: { fundId: restricted.id, projectId: education.id } });
  const campaign = await tx.campaign.create({ data: { name: "مدرستي أولاً", purpose: "مساندة الطلاب في بداية العام الدراسي" } });
  const donor = await tx.donor.create({ data: { name: "أحمد منصور", note: "اسم افتراضي للتدريب" } });
  await tx.donor.create({ data: { name: "مؤسسة جسور الخير", note: "جهة افتراضية للتدريب" } });
  await tx.pledge.create({ data: { donorId: donor.id, campaignId: campaign.id, amount: "12000.00", date: accountingDate(cairoDate()), note: "تعهد تجريبي على دفعات" } });
  const year = cairoDate().slice(0, 4);
  await tx.period.create({ data: { label: "فترة التدريب " + year, start: accountingDate(year + "-01-01"), end: accountingDate(year + "-12-31") } });
}
