import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { db } from "../apps/api/src/db.js";
import { accountingDate, cairoDate } from "../apps/api/src/validation.js";

const origin = process.env.APP_ORIGIN!;
const base = process.env.API_INTERNAL_ORIGIN! + "/api/v1";
const credentials: Record<string, string> = JSON.parse(process.env.IHSAN_TEST_PASSWORDS ?? "{}");
const today = cairoDate();
const date = (delta: number) => new Date(accountingDate(today).getTime() + delta * 86_400_000).toISOString().slice(0, 10);
type Session = { cookie: string; csrf: string; user: { id: string; role: string } };

async function login(name: string, alias = name): Promise<Session> {
  const username = name + ".dev";
  const response = await fetch(base + "/auth/login", { method: "POST", headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ username: alias === name ? username : alias, password: credentials[username] }) });
  assert.equal(response.status, 200);
  return { ...await response.json(), cookie: response.headers.get("set-cookie")!.split(";")[0] };
}
async function call(session: Session, path: string, opts: { body?: unknown; method?: string; status?: number; key?: string } = {}) {
  const headers: Record<string, string> = { Cookie: session.cookie };
  const method = opts.method ?? (opts.body ? "POST" : "GET");
  if (method !== "GET") Object.assign(headers, { Origin: origin, "X-CSRF-Token": session.csrf, "Idempotency-Key": opts.key ?? randomUUID() });
  const multipart = opts.body instanceof FormData;
  if (opts.body && !multipart) headers["Content-Type"] = "application/json";
  const response = await fetch(base + path, { method, headers, body: multipart ? opts.body as FormData : JSON.stringify(opts.body) });
  const data = response.headers.get("content-type")?.includes("json") ? await response.json() : response.headers.get("content-type")?.includes("csv") ?
    await response.text() : Buffer.from(await response.arrayBuffer());
  assert.equal(response.status, opts.status ?? 200, method + " " + path + " · " + (data?.error?.code ?? response.status));
  return data;
}

test("case services, private scope, transitions and independently auditable counts", async t => {
  t.after(() => db.$disconnect());
  const [handler, lead, operations, director, fundraiser, finance, admin] = await Promise.all([
    login("cases", "cases"), login("projectlead"), login("operations"), login("director"), login("fundraiser"), login("accountant"), login("sysadmin"),
  ]);
  assert.equal(handler.user.role, "CASE_MANAGER");
  const queue = async () => (await call(handler, "/case-work-queue")).items;
  assert.deepEqual(await queue(), []);
  await call(handler, "/workspace-summary", { status: 403 });
  await call(lead, "/case-work-queue", { status: 403 });
  const options = await call(handler, "/case-options");
  assert.equal(options.programs.length, 5);
  const tree = await call(admin, "/organization-tree");
  assert.equal(tree.units.find((row: { id: string }) => row.id === "hr").parentId, "administration");
  assert.equal(tree.units.filter((row: { parentId: string; name: string }) => row.parentId === "executive" && row.name.startsWith("قطاع")).length, 6);
  const department = await db.department.findUniqueOrThrow({ where: { name: "العمليات والبرامج" } });
  async function project(name: string, programFieldId: string, scoped = true) {
    return db.project.create({ data: { name, purpose: "سيناريو القبول", departmentId: department.id, programFieldId,
      memberships: { create: scoped ? [{ userId: lead.user.id }, { userId: operations.user.id }] : [] } } });
  }
  const kitchen = await project("مطبخ قبول الحالات", "relief-kitchen");
  const school = await db.project.findUniqueOrThrow({ where: { name: "دعم التعليم" } });
  const training = await project("تأهيل قبول الحالات", "empowerment-employment");
  const community = await project("نشاط قبول الحالات", "community-local");
  const outside = await project("خدمة خارج نطاق المشروع", "health-support", false);
  const well = await project("بئر قبول الحالات", "relief-water");
  const expense = await db.expense.create({ data: { projectId: kitchen.id, creatorId: operations.user.id,
    payee: "مورد اختباري", purpose: "فاتورة أرز واحدة", amount: "100.00", status: "APPROVED", lines: { create: { description: "توريد أرز", amount: "100.00" } } } });

  const create = (title: string) => ({ title, kind: "HOUSEHOLD", region: "منطقة قبول الحالات",
    members: [{ name: "أمينة تدريب", relationship: "الأم" }, { name: "عمر تدريب", relationship: "الابن" }] });
  const [file, hidden] = await Promise.all([
    call(handler, "/cases", { body: create("أسرة القبول") }),
    call(handler, "/cases", { body: create("أسرة خارج النطاق") }),
  ]);
  assert.notEqual(file.code, hidden.code);
  assert.deepEqual(new Set((await queue()).map((row: { caseId: string; action: string }) => row.caseId + ":" + row.action)),
    new Set([file.id + ":RESEARCH", hidden.id + ":RESEARCH"]));
  assert.match(file.code, /^CASE-\d{4}-\d{6}$/);
  const duplications = await call(handler, "/case-duplicates?person=" + encodeURIComponent("أمينة تدريب"));
  assert.equal(duplications.items.length, 2);
  const research = {
    title: "أسرة القبول", region: "منطقة قبول الحالات", contact: "01000000000", researchedOn: date(-12), researcherId: handler.user.id,
    needs: "دعم غذائي وتعليمي وتأهيل", priority: "HIGH", priorityReason: "احتياج موثق", sensitiveNotes: "نص سري لا يظهر للمشروع",
    plan: "وجبات ثم تدريب ثم متابعة", nextStep: "تجهيز الإحالات", nextOn: date(1),
  };
  for (const row of [file, hidden]) {
    await call(handler, "/cases/" + row.id, { method: "PATCH", body: research });
    assert((await queue()).some((task: { caseId: string; action: string }) => task.caseId === row.id && task.action === "OPEN"));
    await call(handler, "/cases/" + row.id + "/status", { body: { status: "OPEN", reason: "اكتمل البحث" } });
  }

  assert.deepEqual(new Set((await queue()).map((row: { caseId: string; action: string }) => row.caseId + ":" + row.action)),
    new Set([file.id + ":UPCOMING", hidden.id + ":UPCOMING"]));

  const privateDoc = new FormData();
  privateDoc.set("file", new Blob(["%PDF-1.7 in-scope"], { type: "application/pdf" }), "case-private.pdf");
  const evidence = await call(handler, "/cases/" + file.id + "/attachments", { body: privateDoc });
  await call(lead, "/attachments/" + evidence.id, { status: 404 });
  await call(lead, "/cases/" + file.id, { status: 403 });
  await call(operations, "/cases/" + hidden.id, { status: 403 });
  const profile = await call(handler, "/cases/" + file.id);
  assert.equal(profile.sensitiveNotes, research.sensitiveNotes);
  assert.equal(profile.events.at(-1).action, "ATTACHMENT_ADDED");
  const mother = profile.members.find((member: { relationship: string }) => member.relationship === "الأم").person.id;
  const son = profile.members.find((member: { relationship: string }) => member.relationship === "الابن").person.id;
  const path = "/cases/" + file.id;
  function refer(projectId: string, personId: string | undefined, additional = {}) {
    return call(handler, path + "/referrals", { body: { personId, projectId, followById: handler.user.id,
      referredOn: date(-10), dueOn: date(-3), reason: "سبب خاص بإدارة الحالة", instructions: "نسّق الموعد مع الحالة", ...additional } });
  }
  const meal = await refer(kitchen.id, mother);
  const education = await refer(school.id, son);
  const employment = await refer(training.id, mother);
  const outsideRef = await call(handler, "/cases/" + hidden.id + "/referrals", { body: {
    projectId: outside.id, followById: handler.user.id, referredOn: date(-4), dueOn: date(-3), reason: "طلبات خارج النطاق",
  } });
  await call(lead, "/case-referrals/" + outsideRef.id, { status: 404 });
  const seen = await call(lead, "/case-referrals/" + meal.id);
  assert.equal(seen.instructions, "نسّق الموعد مع الحالة");
  assert.deepEqual(seen.eligiblePeople.map((person: { id: string }) => person.id), [mother]);
  assert(!JSON.stringify(seen).includes(research.sensitiveNotes));
  assert(!JSON.stringify(seen).includes("سبب خاص"));
  assert(!JSON.stringify(seen).includes(research.contact));
  assert(!JSON.stringify(await call(operations, "/case-referrals/" + meal.id)).includes("أمينة"));

  for (const ref of [meal, education, employment]) await call(lead, "/case-referrals/" + ref.id + "/review", { body: { decision: "ACCEPTED" } });
  const employmentPath = "/case-referrals/" + employment.id;
  const delivery = (personId: string, deliveredOn: string, service: string, unit: string, extra = {}) =>
    ({ personId, deliveredOn, service, unit, quantity: "1", result: "تم التسليم", ...extra });
  const mealPath = "/case-referrals/" + meal.id + "/deliveries";
  const fileData = new FormData();
  fileData.set("file", new Blob(["%PDF-1.7 delivery"], { type: "application/pdf" }), "delivery.pdf");
  const referralEvidence = await call(lead, "/case-referrals/" + meal.id + "/attachments", { body: fileData });
  await call(operations, "/attachments/" + referralEvidence.id, { status: 404 });
  const key = randomUUID();
  const first = delivery(mother, date(-9), "وجبة", "وجبة", { expenseId: expense.id, evidenceId: referralEvidence.id });
  const repeated = await Promise.all([call(lead, mealPath, { body: first, key }), call(lead, mealPath, { body: first, key })]);
  assert.equal(repeated[0].id, repeated[1].id);
  await call(lead, mealPath, { body: { ...first, quantity: "2" }, key, status: 409 });
  await call(lead, mealPath, { body: delivery(mother, date(-8), "وجبة", "وجبة", { expenseId: expense.id }) });
  await call(lead, "/case-referrals/" + education.id + "/deliveries", { body: delivery(son, date(-7), "دعم تعليمي", "جلسة") });
  assert.equal((await call(finance, "/case-financial-links/" + expense.id)).deliveries, 2);
  assert.equal(await db.payment.count({ where: { expenseId: expense.id } }), 0);

  const period = "?from=" + date(-20) + "&to=" + today;
  const filter = period + "&search=" + file.code;
  const metrics = async (params = filter) => (await call(handler, "/case-reports" + params)).indicators;
  const checkNumbers = async (deliveries: number, served: number, achieved: number) => {
    const result = await metrics();
    assert.deepEqual([result.registered, result.households, result.people, result.deliveries, result.empowermentServed, result.empowermentAchieved],
      [1, 1, 2, deliveries, served, achieved]);
    return result;
  };
  assert.equal((await checkNumbers(3, 0, 0)).overdue, 1);
  const scoped = await call(operations, "/case-reports" + period + "&assigneeId=" + handler.user.id);
  assert.equal(scoped.indicators.deliveries, 3);
  assert.equal((await call(operations, "/case-reports" + period + "&assigneeId=" + director.user.id)).indicators.deliveries, 0);
  await call(handler, path + "/followups", { status: 422, body: {
    referralId: employment.id, happenedOn: date(-1), outcome: "EMPLOYED", result: "تم التوظيف", evidence: "إفادة تجريبية",
  } });
  await call(lead, employmentPath + "/deliveries", { body: delivery(mother, date(-5), "تدريب", "جلسة") });
  await checkNumbers(4, 1, 0);
  await call(handler, path + "/followups", { body: {
    referralId: employment.id, happenedOn: date(-1), outcome: "EMPLOYED", result: "تم التوظيف", evidence: "إفادة تجريبية",
  } });
  await checkNumbers(4, 1, 1);

  const estimatesPath = "/community-estimates";
  await call(operations, estimatesPath, { body: { projectId: well.id, region: "قرية قبول البئر",
    from: date(-12), to: date(3), people: 1000, source: "حصر ميداني تجريبي" } });
  assert.equal((await call(handler, estimatesPath + period)).items[0].people, 1000);
  await checkNumbers(4, 1, 1);
  const transition = await refer(community.id, mother, { previousId: employment.id, previousResult: "توظيف ومشاركة", referredOn: date(-1), dueOn: today });
  assert(transition.id);
  assert.equal((await metrics()).transitions, 1);
  assert.equal((await call(handler, path)).referrals.find((row: { id: string }) => row.id === employment.id).state, "TRANSITIONED");
  await checkNumbers(4, 1, 1);

  const membership = { userId: lead.user.id, projectId: kitchen.id };
  await db.membership.delete({ where: { userId_projectId: membership } });
  await call(lead, mealPath, { body: first, key, status: 404 });
  await db.membership.create({ data: membership });

  const data = await call(handler, "/case-report-trace" + filter + "&metric=deliveries");
  assert.equal(data.count, 4);
  assert.equal(new Set(data.items.map((row: { personId: string }) => row.personId)).size, 2);
  const summary = await call(fundraiser, "/case-reports" + period);
  assert.equal(summary.indicators.people, 2);
  await call(director, "/case-report-trace" + period + "&metric=deliveries", { status: 403 });
  await call(fundraiser, "/case-reports" + filter, { status: 403 });
  await call(lead, "/case-report.csv" + period + "&details=1", { status: 403 });
  assert.match(await call(handler, "/case-report.csv" + filter + "&details=1"), /أمينة تدريب/);
  assert.match(await call(director, "/case-report.csv" + period), /الأفراد الفريدون/);
  assert(await db.auditEvent.count({ where: { actorId: handler.user.id, action: "CASE_PERSONAL_EXPORTED" } }));

  await call(admin, "/case-access/" + handler.user.id, { method: "PATCH", body: { notes: false, attachments: false, exportPersonal: false } });
  assert(!Object.hasOwn(await call(handler, path), "sensitiveNotes"));
  await call(handler, "/attachments/" + evidence.id, { status: 404 });
  await call(handler, "/case-report.csv" + filter + "&details=1", { status: 403 });

  await call(lead, "/case-referrals/" + transition.id + "/review", { body: { decision: "RETURNED" }, status: 422 });
  await call(lead, "/case-referrals/" + transition.id + "/review", { body: { decision: "RETURNED", reason: "إعادة الجدولة" } });
  await call(handler, path, { method: "PATCH", body: { ...research, contact: null, sensitiveNotes: undefined, nextOn: today } });
  const colleague = await db.user.create({ data: { username: "other-case-worker", name: "مسؤول حالات آخر", role: "CASE_MANAGER", passwordHash: "unused" } });
  await db.caseFile.update({ where: { id: hidden.id }, data: { assigneeId: colleague.id, nextOn: accountingDate(today) } });
  assert.deepEqual(await queue(), [
    { caseId: file.id, code: file.code, action: "FOLLOWUP", dueOn: today },
    { caseId: file.id, code: file.code, action: "RETURNED", referralId: transition.id },
  ]);
  await call(handler, "/cases/" + hidden.id, { status: 404 });
  await call(handler, path + "/status", { body: { status: "CLOSED", reason: "إغلاق دورة الدعم" } });
  assert.deepEqual(await queue(), []);
  await call(handler, path + "/status", { body: { status: "OPEN", reason: "بدء متابعة إضافية" } });
  assert.equal((await call(handler, path)).code, file.code);
});
