import { Role, type Employee, type Method } from "@prisma/client";
import { config } from "./config.js";
import { financialTransaction, type Tx } from "./db.js";
import { demoUsers } from "./demo-fixture.js";
import { demoInvoice, demoName, donorName, projectStories, storyId } from "./demo-story-data.js";
import { accountingDate, cairoDate } from "./validation.js";
import { audit } from "./modules/audit/service.js";
import { localStorage } from "./modules/documents/storage.js";
import { reserveExpense } from "./modules/finance/funding.js";
import { beginPayment, decidePayment } from "./modules/finance/payments.js";
import { confirmReceipt, returnReceipt, saveReceipt, submitReceipt } from "./modules/fundraising/service.js";
import { reviewLeave, saveLeave } from "./modules/hr/service.js";
import { sessionUser, type Actor } from "./modules/identity/security.js";
import { changeExpense, saveExpense } from "./modules/operations/service.js";

const dataset = { key: "foundation", version: 1 };
const iso = (date: Date) => date.toISOString().slice(0, 10);
const plusDays = (date: Date, days: number) => new Date(date.getTime() + days * 86_400_000);

async function demoDays(tx: Tx) {
  const today = accountingDate(cairoDate());
  const start = new Date(today);
  start.setUTCDate(1);
  start.setUTCMonth(start.getUTCMonth() - 6);
  const lastOfStartMonth = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate();
  start.setUTCDate(Math.min(today.getUTCDate(), lastOfStartMonth));
  const yearEnd = new Date(Date.UTC(today.getUTCFullYear(), 11, 31));
  const existing = await tx.period.findMany({ where: { start: { lte: yearEnd }, end: { gte: start } }, orderBy: { start: "asc" } });
  const open: Date[] = [];
  let gap: Date | undefined;
  for (let date = start; date <= plusDays(yearEnd, 1); date = plusDays(date, 1)) {
    const period = existing.find(row => row.start <= date && row.end >= date);
    if (date <= yearEnd && !period) gap ??= date;
    else if (gap) {
      await tx.period.create({ data: { id: storyId("period-" + iso(gap)), label: "فترة الديمو " + iso(gap), start: gap, end: plusDays(date, -1) } });
      gap = undefined;
    }
    if (date <= today && !period?.closedAt) open.push(date);
  }
  if (!open.length) throw new Error("Foundation demo requires an open accounting date within the previous six months.");
  return {
    historical: (index: number, count: number) => open[Math.floor(index * (open.length - 1) / (count - 1))]!,
    recent: (days: number) => open[Math.max(0, open.length - 1 - days)]!,
    start, today,
  };
}

type Actors = Record<Exclude<Role, "CASE_MANAGER">, Actor>;

async function seedStaff(tx: Tx, actors: Actors, departments: string[], dates: Awaited<ReturnType<typeof demoDays>>) {
  const departmentByRole: Record<keyof Actors, number> = {
    DIRECTOR: 0, SYSADMIN: 0, AUDITOR: 0, FUNDRAISER: 1, ACCOUNTANT: 2, FINANCE_LEAD: 2, HR: 3,
    OPERATIONS: 4, PROJECT_LEAD: 4, EMPLOYEE: 4,
  };
  const profiles = new Map<keyof Actors, Employee>();
  const roles = [Role.DIRECTOR, Role.PROJECT_LEAD, Role.FINANCE_LEAD, Role.FUNDRAISER, Role.HR,
    Role.SYSADMIN, Role.AUDITOR, Role.ACCOUNTANT, Role.OPERATIONS, Role.EMPLOYEE];
  for (const role of roles) {
    const user = actors[role];
    const existing = await tx.employee.findUnique({ where: { userId: user.id } });
    const manager = role === "ACCOUNTANT" ? profiles.get("FINANCE_LEAD") : ["EMPLOYEE", "OPERATIONS"].includes(role)
      ? profiles.get("PROJECT_LEAD") : profiles.get("DIRECTOR");
    const profile = existing ?? await tx.employee.create({ data: {
      id: storyId("staff-" + role), name: user.name, userId: user.id, title: role === "SYSADMIN" ? "مسؤول النظام" : "مراجع داخلي",
      departmentId: departments[departmentByRole[role]]!, managerId: manager?.id, hiredAt: dates.start,
    } });
    if (existing && manager && !existing.managerId && existing.active &&
      existing.name === demoUsers.find(entry => entry.role === role)?.name &&
      existing.departmentId === departments[departmentByRole[role]]) {
      let parentId: string | null = manager.id;
      const ancestors = new Set([existing.id]);
      while (parentId && !ancestors.has(parentId)) {
        ancestors.add(parentId);
        const parent: { managerId: string | null } = await tx.employee.findUniqueOrThrow({ where: { id: parentId }, select: { managerId: true } });
        parentId = parent.managerId;
      }
      if (!parentId) await tx.employee.updateMany({
        where: { id: existing.id, managerId: null }, data: { managerId: manager.id },
      });
    }
    profiles.set(role, profile);
  }
  const teams = [
    ["مساعد تنمية الموارد", Role.FUNDRAISER], ["أخصائي حسابات", Role.FINANCE_LEAD], ["منسق شؤون الموظفين", Role.HR],
    ["مشرف توريد ميداني", Role.PROJECT_LEAD], ["منسق مشروعات مجتمعية", Role.PROJECT_LEAD], ["مساعد متابعة الأنشطة", Role.DIRECTOR],
  ] as const;
  const employees = Array.from({ length: 34 }, (_, index) => {
    const [title, role] = teams[index % teams.length]!;
    return {
      id: storyId("staff-" + index), name: demoName(index + 150), title, managerId: profiles.get(role)!.id,
      departmentId: departments[index % teams.length === 4 ? 5 : departmentByRole[role]]!, active: index !== 7,
      hiredAt: index === 33 ? dates.recent(2) : dates.historical(index, 34), email: `staff-${index + 1}@example.invalid`,
    };
  });
  await tx.employee.createMany({ data: employees });
  for (const [index, outcome] of ["DRAFT", "SUBMITTED", "RETURN", "APPROVE", "REJECT"].entries()) {
    const start = iso(plusDays(dates.today, index * 3));
    const leave = await saveLeave(tx, actors.EMPLOYEE, { start, end: start, reason: ["موعد عائلي", "موعد طبي", "التزام أسري", "إجازة سنوية", "موعد حكومي"][index]! });
    if (outcome === "DRAFT") continue;
    const managerId = profiles.get("EMPLOYEE")!.managerId;
    const manager = [...profiles.entries()].find(([, profile]) => profile.id === managerId);
    if (!manager || !manager[1].active || !actors[manager[0]].active) continue;
    await reviewLeave(tx, actors.EMPLOYEE, leave.id, { action: "SUBMIT" });
    if (outcome === "RETURN" || outcome === "APPROVE" || outcome === "REJECT") {
      await reviewLeave(tx, actors[manager[0]], leave.id, { action: outcome, reason: "يرجى التنسيق مع تغطية نقطة الخدمة." });
    }
  }
  const archivedLeave = await tx.leaveRequest.create({ data: {
    employeeId: employees[7]!.id, start: dates.recent(40), end: dates.recent(40), reason: "إجازة سنوية قبل انتهاء التكليف", status: "APPROVED",
  } });
  await audit(tx, actors.HR.id, "LEAVE", archivedLeave.id, "APPROVED", "طلب مؤرشف من فترة عمل الموظف.");
}

export async function seedFoundation() {
  const storage = localStorage(config().uploads);
  const files: string[] = [];
  try {
    return await financialTransaction(async tx => {
      if (await tx.demoDataset.findUnique({ where: { key: dataset.key } })) return null;
      const users = await tx.user.findMany({ where: { demo: true, username: { endsWith: ".dev" } }, select: sessionUser });
      const actors = Object.fromEntries(users.filter(user => user.username === user.role.toLowerCase().replaceAll("_", "") + ".dev").map(user => [user.role, user])) as Actors;
      if (!Object.values(Role).filter(role => role !== "CASE_MANAGER").every(role => actors[role])) throw new Error("Foundation demo requires the ten existing demo accounts.");

      const dates = await demoDays(tx);
      const previousEmployees = await tx.employee.count();
      const departmentNames = ["الإدارة التنفيذية", "تنمية الموارد", "المالية", "الموارد البشرية", "العمليات", "البرامج المجتمعية"];
      const departments = [];
      for (const name of departmentNames) {
        departments.push((await tx.department.upsert({ where: { name }, update: {}, create: { name } })).id);
      }
      await tx.$queryRaw`SELECT 1::int FROM pg_advisory_xact_lock(20261208, 2)`;
      await seedStaff(tx, actors, departments, dates);

      const cash = await tx.treasury.findFirstOrThrow({ where: { kind: "CASH", active: true }, orderBy: { name: "asc" } });
      const bank = await tx.treasury.findFirstOrThrow({ where: { kind: "BANK", active: true }, orderBy: { name: "asc" } });
      const general = await tx.fund.findUniqueOrThrow({ where: { name: "الصندوق العام", active: true, restriction: null } });
      const projects = new Map<string, { id: string; fund: string; approver: Actor }>();
      const uniqueName = async (name: string) => await tx.project.findUnique({ where: { name } }) ? `${name} · الديمو` : name;
      for (const [index, story] of projectStories.entries()) {
        const approver = index < 4 || index % 3 === 0 ? actors.PROJECT_LEAD : actors.FINANCE_LEAD;
        const id = storyId("project-" + story.key);
        const name = await uniqueName(story.name);
        await tx.project.create({ data: {
          id, name, purpose: story.purpose, state: story.state, target: story.target, leadId: approver.id, departmentId: departments[index % 2 + 4]!,
          startDate: story.state === "PLANNED" ? dates.today : dates.start,
          endDate: story.state === "COMPLETED" ? dates.recent(2) : plusDays(dates.today, 90),
          memberships: { create: [...new Set([actors.OPERATIONS.id, approver.id])].map(userId => ({ userId })) },
          rules: { create: { userId: approver.id, limit: 250000 } },
        } });
        const fund = story.key === "emergency" ? general : await tx.fund.create({ data: {
          id: storyId("fund-" + story.key), name: "تمويل · " + name, restriction: "مخصص لهذا المشروع التجريبي",
          projects: { create: { projectId: id } },
        } });
        projects.set(story.key, { id, fund: fund.id, approver });
      }
      const donors = Array.from({ length: 147 }, (_, index) => ({
        id: storyId("donor-" + index), name: donorName(index), kind: index < 18 ? "ORGANIZATION" as const : "INDIVIDUAL" as const,
        note: "بيانات متبرع خيالي لأغراض العرض", active: index % 37 !== 36,
      }));
      await tx.donor.createMany({ data: donors });

      const receive = async (key: string, value: number, date: Date, options: {
        fund: string; pooled?: boolean; donorId?: string; pledgeId?: string; bank?: boolean;
        state?: "DRAFT" | "SUBMITTED" | "RETURNED"; allocations?: { fundId: string; amount: string; pooled: boolean }[];
      }) => {
        const id = storyId("receipt-" + key);
        await saveReceipt(tx, actors.FUNDRAISER, {
          amount: String(value), date: iso(date), treasuryId: options.bank ? bank.id : cash.id, method: options.bank ? "BANK_TRANSFER" : "CASH",
          reference: "DEMO-" + key, instruction: "تحصيل تجريبي خيالي", donorId: options.donorId, pledgeId: options.pledgeId,
          allocations: options.allocations ?? [{ fundId: options.fund, amount: String(value), pooled: options.pooled ?? true }],
        }, undefined, { id, createdAt: date });
        if (options.state !== "DRAFT") {
          await submitReceipt(tx, actors.FUNDRAISER, id);
          if (options.state === "RETURNED") await returnReceipt(tx, actors.ACCOUNTANT, id, "أرفق إثبات التحويل البنكي ثم أعد التقديم.");
          else if (!options.state) await confirmReceipt(tx, actors.ACCOUNTANT, id);
        }
        return id;
      };
      const kitchen = projects.get("kitchen")!, well = projects.get("well")!, school = projects.get("school")!;
      await receive("KITCHEN-01", 50000, dates.recent(24), { fund: kitchen.fund, donorId: donors[0]!.id });
      await receive("KITCHEN-02", 30000, dates.recent(7), { fund: kitchen.fund });
      await receive("WELL-01", 38000, dates.recent(30), { fund: well.fund, donorId: donors[1]!.id });
      const wellPledge = await tx.pledge.create({ data: {
        id: storyId("pledge-well"), projectId: well.id, amount: 60000, donorId: donors[2]!.id, date: dates.recent(24), monthly: true,
        note: "تعهد شهري للمساهمة في مراحل الحفر وتركيب المضخة",
      } });
      await receive("WELL-02", 20000, dates.recent(10), { fund: well.fund, donorId: donors[2]!.id, pledgeId: wellPledge.id });
      const split = await receive("EDUCATION-10000", 10000, dates.recent(14), { fund: school.fund, donorId: donors[3]!.id,
        allocations: [{ fundId: school.fund, amount: "7000", pooled: false }, { fundId: general.id, amount: "3000", pooled: true }],
      });
      const assigned = await tx.receiptAllocation.findFirstOrThrow({ where: { receiptId: split, fundId: school.fund } });
      const sample = projectStories.slice(3).filter(story => story.state !== "PLANNED");
      const pledgeIds = [];
      for (let index = 0; index < 14; index++) {
        const pledge = await tx.pledge.create({ data: {
          id: storyId("pledge-" + index), donorId: donors[index + 5]!.id, date: dates.start, amount: 8000 + index * 100,
          monthly: true, note: "تعهد شهري تجريبي على ست دفعات",
        } });
        pledgeIds.push(pledge.id);
      }
      for (let index = 0; index < 345; index++) {
        const story = sample[index % sample.length]!;
        const pledge = index < 42 ? index % 14 : undefined;
        const donorId = pledge !== undefined ? donors[pledge + 5]!.id : index % 13 === 0 ? undefined :
          donors[index < 188 ? index - 42 : (index * 17) % donors.length]!.id;
        const state = index >= 332 && index !== 344 ? (["SUBMITTED", "RETURNED", "DRAFT"] as const)[index % 3] : undefined;
        await receive("R-" + (index + 1), pledge !== undefined ? 850 + pledge * 15 : 900 + (index * 223) % 3500, dates.historical(index, 345), {
          fund: projects.get(story.key)!.fund, bank: index % 4 === 0, donorId, state,
          pledgeId: pledge !== undefined ? pledgeIds[pledge] : undefined,
        });
      }

      const attach = async (kind: "EXPENSE" | "PAYMENT", recordId: string, reference: string, filename: string, amount: number) => {
        const data = demoInvoice(reference, amount);
        const storageId = await storage.put(data);
        files.push(storageId);
        const id = storyId("invoice-" + reference);
        await tx.attachment.create({ data: {
          id, kind, recordId, actorId: actors.ACCOUNTANT.id, filename, storageId, mediaType: "application/pdf", bytes: data.length,
        } });
        await audit(tx, actors.ACCOUNTANT.id, kind, recordId, "ATTACHMENT_ADDED", "مستند خيالي للعرض", { attachmentId: id });
      };

      const expense = async (key: string, projectKey: string, purpose: string, value: number, date: Date, options: {
        status?: "DRAFT" | "PENDING" | "RETURN" | "REJECT" | "APPROVE" | "RESERVE"; payments?: number[];
        allocationId?: string; filename?: string;
      }) => {
        const project = projects.get(projectKey)!;
        const id = storyId("expense-" + key);
        const story = projectStories.find(row => row.key === projectKey)!;
        await saveExpense(tx, actors.OPERATIONS, {
          projectId: project.id, purpose, payee: story.supplier, lines: [{ description: purpose, amount: String(value) }],
        }, undefined, { id, createdAt: date });
        if (options.filename) await attach("EXPENSE", id, key, options.filename, value);
        if (options.status === "DRAFT") return;
        await changeExpense(tx, actors.OPERATIONS, id, { action: "SUBMIT" });
        if (options.status === "PENDING") return;
        if (options.status === "RETURN" || options.status === "REJECT") {
          await changeExpense(tx, project.approver, id, { action: options.status, reason: options.status === "RETURN" ? "أرفق عرض سعر مفصل ببنود التوريد قبل إعادة التقديم." : "البنود مكررة في طلب سابق لنفس النشاط." });
          return;
        }
        await changeExpense(tx, project.approver, id, { action: "APPROVE" });
        if (options.status === "APPROVE") return;
        await reserveExpense(tx, actors.ACCOUNTANT, id, [{ fundId: project.fund, allocationId: options.allocationId, amount: String(value) }]);
        if (options.status === "RESERVE") return;
        for (const [index, amount] of (options.payments ?? [value]).entries()) {
          const method: Method = "CASH";
          const payment = await beginPayment(tx, actors.ACCOUNTANT, id, { amount: String(amount), method, treasuryId: cash.id });
          const reference = key + "-" + (index + 1);
          await decidePayment(tx, actors.ACCOUNTANT, payment.id, { action: "POST", date: iso(date), reference: "DEMO-" + reference });
          if (options.filename) await attach("PAYMENT", payment.id, reference, `إثبات دفع ${index + 1} - ${options.filename}`, amount);
        }
      };

      await expense("KITCHEN-RICE", "kitchen", "شراء أرز للمطبخ", 18000, dates.recent(9), { filename: "فاتورة توريد الأرز.pdf" });
      await expense("KITCHEN-VEG", "kitchen", "شراء خضار للوجبات", 7500, dates.recent(6), { filename: "فاتورة توريد الخضار.pdf" });
      await expense("KITCHEN-PACK", "kitchen", "شراء عبوات لتعبئة الوجبات", 4500, dates.recent(4), { filename: "فاتورة شراء العبوات.pdf" });
      await expense("KITCHEN-NEXT", "kitchen", "توريد مؤن دفعة الأسبوع القادم", 12000, dates.recent(1), { status: "RESERVE" });
      await expense("WELL-SITE", "well", "دراسة موقع البئر واختبار التربة", 9000, dates.recent(12), { filename: "فاتورة دراسة الموقع.pdf" });
      await expense("WELL-DRILL", "well", "الدفعة الأولى لأعمال حفر البئر", 28000, dates.recent(1), { status: "PENDING" });
      await expense("WELL-PUMP", "well", "تركيب مضخة بعد انتهاء الحفر", 22000, dates.recent(0), { status: "DRAFT" });
      await expense("EDUCATION-5500", "school", "سداد مصروفات الدراسة على دفعتين", 5500, dates.recent(8), {
        allocationId: assigned.id, payments: [2000, 3500], filename: "مطالبة المصروفات الدراسية.pdf",
      });
      await expense("GENERAL-POOL", "emergency", "نقل مساعدات عاجلة من الصندوق المشترك", 2400, dates.recent(2), { filename: "فاتورة نقل المساعدات.pdf" });
      for (let index = 0; index < 91; index++) {
        const story = sample[index % sample.length]!;
        const stage = Math.floor(index / sample.length);
        const status = (["PENDING", "RETURN", "DRAFT", "REJECT", "APPROVE", "RESERVE"] as const)[index % 6];
        const completed = story.state === "COMPLETED";
        const date = dates.historical(index + 14, 105);
        await expense("E-" + (index + 1), story.key, `${story.task} · دفعة ${stage + 1}`, 1150 + (index * 139) % 3350,
          completed && date > dates.recent(2) ? dates.recent(2) : date, {
            status: index < 56 || completed ? undefined : status,
            filename: completed && stage === 0 ? "فاتورة التوريد النهائية.pdf" : undefined,
          });
      }
      await tx.statement.create({ data: {
        id: storyId("statement-difference"), treasuryId: bank.id, date: dates.recent(0), amount: 1750, reference: "DEMO-كشف إيداع قيد المطابقة",
      } });
      await tx.demoDataset.create({ data: dataset });
      return { donors: 147, projects: 18, employees: await tx.employee.count() - previousEmployees, receipts: 350, expenses: 100 };
    }, 90_000);
  } catch (error) {
    await Promise.allSettled(files.map(id => storage.remove(id)));
    throw error;
  }
}
