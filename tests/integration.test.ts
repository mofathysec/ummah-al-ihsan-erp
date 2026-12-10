import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { db } from "../apps/api/src/db.js";
import { cairoDate } from "../apps/api/src/validation.js";

const origin = process.env.APP_ORIGIN!;
const base = process.env.API_INTERNAL_ORIGIN! + "/api/v1";
const credentials: Record<string, string> = JSON.parse(process.env.IHSAN_TEST_PASSWORDS ?? "{}");
const date = cairoDate();

type Session = { cookie: string; csrf: string; user: { id: string; role: string } };
async function login(name: string): Promise<Session> {
  const username = name + ".dev";
  const result = await fetch(base + "/auth/login", { method: "POST", headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ username, password: credentials[username] }) });
  assert.equal(result.status, 200, "login for " + name);
  const cookie = result.headers.get("set-cookie")!;
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /SameSite=Lax/i);
  const session = await result.json();
  return { ...session, cookie: cookie.split(";")[0] };
}
async function call(path: string, session: Session, options: { body?: unknown; method?: string; key?: string; status?: number; csrf?: string; origin?: string } = {}) {
  const method = options.method ?? (options.body !== undefined ? "POST" : "GET");
  const headers: Record<string, string> = { Cookie: session.cookie };
  if (method !== "GET") {
    headers.Origin = options.origin ?? origin;
    headers["X-CSRF-Token"] = options.csrf ?? session.csrf;
    headers["Idempotency-Key"] = options.key ?? randomUUID();
  }
  const multipart = options.body instanceof FormData;
  if (options.body !== undefined && !multipart) headers["Content-Type"] = "application/json";
  const response = await fetch(base + path, { method, headers, body: multipart ? options.body as FormData : JSON.stringify(options.body) });
  const output = response.headers.get("content-type")?.includes("json") ? await response.json() : await response.text();
  assert.equal(response.status, options.status ?? 200, `${method} ${path} · ${output?.error?.code ?? response.status}`);
  return output;
}
const sum = (body: { received: string; reserved: string; paid: string; available: string }) => [body.received, body.reserved, body.paid, body.available];

test("financial and authorization acceptance against isolated PostgreSQL", async t => {
  t.after(async () => db.$disconnect());
  const collector = await login("fundraiser");
  const accountant = await login("accountant");
  const finance = await login("financelead");
  const requester = await login("operations");
  const approver = await login("projectlead");
  const hr = await login("hr");
  const employee = await login("employee");
  const admin = await login("sysadmin");
  const director = await login("director");
  const auditor = await login("auditor");
  const [education, general, cash, bank, school, outreach] = await Promise.all([
    db.fund.findUniqueOrThrow({ where: { name: "صندوق التعليم" } }),
    db.fund.findUniqueOrThrow({ where: { name: "الصندوق العام" } }),
    db.treasury.findUniqueOrThrow({ where: { name: "الصندوق الرئيسي" } }),
    db.treasury.findUniqueOrThrow({ where: { name: "الحساب البنكي المحلي" } }),
    db.project.findUniqueOrThrow({ where: { name: "دعم التعليم" } }),
    db.project.findUniqueOrThrow({ where: { name: "دعم الأسر" } }),
  ]);
  const pledge = await db.pledge.findFirstOrThrow();
  const receiptInput = {
    date, amount: "10000.00", method: "CASH", treasuryId: cash.id, reference: "COLLECTION-10000", instruction: "٧٠٠٠ جنيه للتعليم",
    donorId: pledge.donorId, campaignId: pledge.campaignId, pledgeId: pledge.id,
    allocations: [{ fundId: education.id, amount: "7000.00", pooled: false }, { fundId: general.id, amount: "3000.00", pooled: true }],
  };
  const body = (amount: string, purpose: string, projectId = school.id) => ({ projectId, payee: "مدرسة النيل", purpose, lines: [{ description: purpose, amount }] });
  async function requestExpense(amount: string, purpose: string, projectId = school.id, by = approver) {
    const expense = await call("/expenses", requester, { body: body(amount, purpose, projectId) });
    await call(`/expenses/${expense.id}/review`, requester, { body: { action: "SUBMIT" } });
    const rejected = await call(`/expenses/${expense.id}/review`, requester, { body: { action: "APPROVE" }, status: 403 });
    assert.equal(rejected.error.code, "SELF_APPROVAL");
    await call(`/expenses/${expense.id}/review`, by, { body: { action: "APPROVE" } });
    return expense;
  }
  async function evidence(path: string, actor: Session, filename: string) {
    const file = new FormData();
    file.set("file", new Blob(["%PDF-1.7\nfor tests"], { type: "application/pdf" }), filename);
    return call(path + "/attachments", actor, { body: file });
  }
  async function balance() {
    const report = await call("/reports/finance", accountant);
    return { education: report.funds.find((row: { id: string }) => row.id === education.id), general: report.funds.find((row: { id: string }) => row.id === general.id), totals: report.totals };
  }

  let receiptId: string;
  let allocationId: string;
  let expenseId: string;
  let firstPaymentJournal: string;
  await t.test("return, resubmit, confirm once, and reserve a specific allocation", async () => {
    await call("/receipts", collector, { body: { ...receiptInput, amount: "10000.001" }, status: 422 });
    await call("/receipts", collector, { body: { ...receiptInput, amount: "9999.00" }, status: 422 });
    const row = await call("/receipts", collector, { body: receiptInput });
    receiptId = row.id;
    const proof = await evidence("/receipts/" + receiptId, collector, "collection.pdf");
    await call("/receipts/" + receiptId + "/submit", collector, { body: {}, csrf: "inappropriate", status: 403 });
    await call("/receipts/" + receiptId + "/submit", collector, { body: {}, origin: "https://elsewhere.invalid", status: 403 });
    await call("/receipts/" + receiptId + "/submit", collector, { body: {} });
    assert.deepEqual(sum((await balance()).education), ["0.00", "0.00", "0.00", "0.00"]);
    await call("/receipts/" + receiptId + "/return", accountant, { body: { reason: "يرجى مراجعة المستند" } });
    await call("/receipts/" + receiptId, collector, { method: "PATCH", body: receiptInput });
    await call("/receipts/" + receiptId + "/submit", collector, { body: {} });
    await call("/receipts/" + receiptId + "/confirm", admin, { body: {}, status: 403 });
    const key = randomUUID();
    const confirmed = await Promise.all([1, 2].map(() => call("/receipts/" + receiptId + "/confirm", accountant, { body: {}, key })));
    assert.deepEqual(confirmed[0], confirmed[1]);
    await call("/receipts/" + receiptId + "/confirm", accountant, { body: { wrong: 1 }, key, status: 409 });
    assert.equal(await db.journal.count({ where: { receiptId } }), 1);

    const details = await call("/receipts/" + receiptId, accountant);
    assert.equal(details.instruction, receiptInput.instruction);
    assert.equal(details.attachments[0].id, proof.id);
    assert.match(await call("/attachments/" + proof.id, auditor), /^%PDF/);
    assert.equal((await call("/pledges", collector)).items[0].outstanding, "2000.00");
    allocationId = details.allocations.find((item: { fundId: string }) => item.fundId === education.id).id;

    const expense = await requestExpense("5500.00", "مصروفات مدرسية");
    expenseId = expense.id;
    await call(`/expenses/${expenseId}/reserve`, accountant, { body: { choices: [{ fundId: education.id, allocationId, amount: "5500.00" }] } });
    assert.deepEqual(sum((await balance()).education), ["7000.00", "5500.00", "0.00", "1500.00"]);
  });

  await t.test("partial and full payment, safe retries and linked evidence in both directions", async () => {
    await call(`/expenses/${expenseId}/payments`, accountant, { body: { treasuryId: cash.id, method: "CASH", amount: "5500.01" }, status: 409 });
    const intent = { treasuryId: cash.id, method: "CASH", amount: "2000.00" };
    const key = randomUUID();
    await call(`/expenses/${expenseId}/payments`, admin, { body: intent, status: 403 });
    const first = await call(`/expenses/${expenseId}/payments`, accountant, { body: intent, key });
    await call(`/payments/${first.id}/decision`, admin, { body: { action: "POST", date, reference: "DENIED-ADMIN" }, status: 403 });
    assert.equal((await call(`/expenses/${expenseId}/payments`, accountant, { body: intent, key })).id, first.id);
    await call(`/expenses/${expenseId}/payments`, accountant, { body: intent, status: 409 });
    await call(`/payments/${first.id}/decision`, accountant, { body: { action: "UNCERTAIN", reason: "جاري التأكد من الخصم" } });
    await call(`/payments/${first.id}/decision`, accountant, { body: { action: "POST", date, reference: "PAY-2000" }, status: 422 });
    await evidence("/payments/" + first.id, accountant, "payment-proof.pdf");
    const post = { action: "POST", date, reference: "PAY-2000", reason: "تم التحقق من الإيصال" };
    const postKey = randomUUID();
    const results = await Promise.all([1, 2].map(() => call(`/payments/${first.id}/decision`, accountant, { body: post, key: postKey })));
    assert.deepEqual(results[0], results[1]);
    firstPaymentJournal = results[0].journalId;
    assert.equal(await db.journal.count({ where: { paymentId: first.id } }), 1);
    assert.deepEqual(sum((await balance()).education), ["7000.00", "3500.00", "2000.00", "1500.00"]);
    const second = await call(`/expenses/${expenseId}/payments`, accountant, { body: { ...intent, amount: "3500.00" } });
    await call(`/payments/${second.id}/decision`, accountant, { body: { action: "POST", date, reference: "PAY-3500" } });
    const final = await balance();
    assert.deepEqual(sum(final.education), ["7000.00", "0.00", "5500.00", "1500.00"]);
    assert.deepEqual(sum(final.general), ["3000.00", "0.00", "0.00", "3000.00"]);
    assert.equal(final.totals.remaining, "4500.00");
    const expense = await call("/expenses/" + expenseId, auditor);
    assert.equal(expense.reserves[0].receipt.id, receiptId);
    assert.equal(expense.reserves[0].allocationId, allocationId);
    const report = await call("/reports/funds/" + education.id, auditor);
    assert.deepEqual(sum(report), ["7000.00", "0.00", "5500.00", "1500.00"]);
    assert.equal(report.items[0].expense.id, expenseId);
    const movements = await call("/journals?fundId=" + education.id, auditor);
    assert.deepEqual(movements.items.map((row: { movementAmount: string }) => row.movementAmount).sort(), ["-2000.00", "-3500.00", "7000.00"]);
    assert.equal((await call("/journals?fundId=" + education.id + "&movement=receipts", auditor)).count, 1);
    const journal = await call("/journals/" + firstPaymentJournal, auditor);
    const debits = journal.lines.reduce((sum: bigint, row: { debit: string }) => sum + BigInt(row.debit.replace(".", "")), 0n);
    const credits = journal.lines.reduce((sum: bigint, row: { credit: string }) => sum + BigInt(row.credit.replace(".", "")), 0n);
    assert.equal(debits, credits);
    assert.equal(journal.payment.expenseId, expenseId);
    assert.equal(journal.actor.id, accountant.user.id);
    assert(expense.events.some((event: { action: string; actor: { id: string } }) => event.action === "APPROVED" && event.actor.id === approver.user.id));
    assert.equal(expense.payments[0].reference, "PAY-2000");
    assert.equal(expense.payments[0].attachments[0].filename, "payment-proof.pdf");
    const receipt = await call("/receipts/" + receiptId, auditor);
    assert.equal(receipt.uses[0].expense.id, expenseId);
    assert.deepEqual(receipt.uses[0].uses.map((use: { payment: { reference: string } }) => use.payment.reference).sort(), ["PAY-2000", "PAY-3500"]);
  });

  await t.test("seeded role contract: one allowed and one denied API operation per role", async () => {
    const policy = [
      { who: admin, allowed: "/approval-rules", denied: "/journals" },
      { who: collector, allowed: "/receipts/" + receiptId, denied: "/reports/finance.csv" },
      { who: accountant, allowed: "/journals/" + firstPaymentJournal, denied: "/approval-rules" },
      { who: finance, allowed: "/periods", denied: "/users" },
      { who: requester, allowed: "/expenses/" + expenseId, denied: "/receipts/" + receiptId },
      { who: approver, allowed: "/expenses?pending=1", denied: "/reports/finance.csv" },
      { who: hr, allowed: "/employees", denied: "/journals/" + firstPaymentJournal },
      { who: employee, allowed: "/leave?mine=1", denied: "/expenses/" + expenseId },
      { who: director, allowed: "/reports/finance", denied: "/reports/funds/" + education.id },
      { who: auditor, allowed: "/reports/finance.csv", denied: "/journals/" + firstPaymentJournal + "/reverse", body: { date, reason: "محاولة مرفوضة" } },
    ];
    for (const entry of policy) {
      await call(entry.allowed, entry.who);
      const denied = await call(entry.denied, entry.who, { body: entry.body, status: 403 });
      assert.equal(denied.error.code, "FORBIDDEN", entry.who.user.role);
    }
    const aboveLimit = await call("/expenses", requester, { body: body("10000.01", "اختبار سقف المشروع") });
    await call(`/expenses/${aboveLimit.id}/review`, requester, { body: { action: "SUBMIT" } });
    const projectDetail = await call("/expenses/" + aboveLimit.id, approver);
    assert.equal(projectDetail.canApprove, false);
    assert.equal(projectDetail.eligibleFunding, undefined);
    const denied = await call(`/expenses/${aboveLimit.id}/review`, approver, { body: { action: "APPROVE" }, status: 403 });
    assert.equal(denied.error.code, "APPROVAL_SCOPE");
    assert((await call("/expenses?pending=1", finance)).items.some((row: { id: string }) => row.id === aboveLimit.id));
    const approved = await call(`/expenses/${aboveLimit.id}/review`, finance, { body: { action: "APPROVE" } });
    assert.equal(approved.status, "APPROVED");
  });

  await t.test("the requester can read return and rejection reasons without a financial movement", async () => {
    const before = sum((await balance()).education);
    const expense = await call("/expenses", requester, { body: body("50.00", "مراجعة رسوم نشاط") });
    const path = `/expenses/${expense.id}`;
    await call(path + "/review", requester, { body: { action: "SUBMIT" } });
    assert.deepEqual(sum((await balance()).education), before);
    await call(path + "/review", approver, { body: { action: "RETURN" }, status: 422 });
    await call(path + "/review", approver, { body: { action: "RETURN", reason: "يرجى إرفاق طلب المدرسة" } });
    const returned = await call(path, requester);
    assert.equal(returned.status, "RETURNED");
    assert.equal(returned.nextRole, "OPERATIONS");
    assert.equal(returned.events.at(-1).reason, "يرجى إرفاق طلب المدرسة");
    assert.equal(returned.events.at(-1).actor.id, approver.user.id);
    assert(returned.events.at(-1).createdAt);
    await call(path + "/review", requester, { body: { action: "SUBMIT" } });
    await call(path + "/review", approver, { body: { action: "REJECT", reason: "خارج ميزانية المشروع" } });
    const rejected = await call(path, requester);
    assert.equal(rejected.status, "REJECTED");
    assert.equal(rejected.events.at(-1).reason, "خارج ميزانية المشروع");
    assert.deepEqual(sum((await balance()).education), before);
  });

  await t.test("oversubscription, incompatible restriction, and pooled funding", async () => {
    const a = await requestExpense("1000.00", "التنافس الأول");
    const b = await requestExpense("1000.00", "التنافس الثاني");
    const option = { choices: [{ fundId: education.id, allocationId, amount: "1000.00" }] };
    const statuses = await Promise.all([a, b].map(row => fetch(base + `/expenses/${row.id}/reserve`, {
      method: "POST", headers: { Cookie: accountant.cookie, Origin: origin, "X-CSRF-Token": accountant.csrf, "Idempotency-Key": randomUUID(), "Content-Type": "application/json" },
      body: JSON.stringify(option),
    }).then(response => response.status)));
    assert.deepEqual(statuses.sort(), [200, 409]);
    assert.equal((await balance()).education.available, "500.00");
    const winner = await db.reservation.findFirstOrThrow({ where: { expenseId: { in: [a.id, b.id] } } });
    await call(`/expenses/${winner.expenseId}/review`, accountant, { body: { action: "CANCEL", reason: "إلغاء المثال" } });
    assert.equal((await balance()).education.available, "1500.00");
    await db.membership.create({ data: { userId: requester.user.id, projectId: outreach.id } });
    const pooled = await requestExpense("100.00", "مساعدة أسرية", outreach.id, finance);
    await call(`/expenses/${pooled.id}/reserve`, accountant, { body: { choices: [{ fundId: education.id, allocationId, amount: "100.00" }] }, status: 422 });
    await call(`/expenses/${pooled.id}/reserve`, accountant, { body: { choices: [{ fundId: general.id, amount: "100.00" }] } });
    const details = await call("/expenses/" + pooled.id, auditor);
    assert.equal(details.reserves[0].fund.name, general.name);
    assert.equal(details.reserves[0].specificallyAssigned, false);
    assert.equal(details.reserves[0].receipt, undefined);
    assert.equal((await call("/receipts/" + receiptId, auditor)).uses.some((use: { expenseId: string }) => use.expenseId === pooled.id), false);
    const privateFile = await evidence("/expenses/" + pooled.id, accountant, "outreach.pdf");
    await call("/expenses/" + pooled.id, approver, { status: 404 });
    await call("/attachments/" + privateFile.id, approver, { status: 404 });
    await call("/reports/finance", approver, { status: 403 });
    await call("/reports/finance.csv", director, { status: 403 });
    const totals = await call("/reports/finance", director);
    assert.equal(totals.funds, undefined);
    assert.equal(totals.treasuries, undefined);
  });

  await t.test("transfer and bank reconciliation preserve income, reversal preserves audit history", async () => {
    const initialIncome = (await balance()).totals.donationIncome;
    const transfer = await call("/transfers", accountant, { body: { fromId: cash.id, toId: bank.id, amount: "1000.00", date, reference: "MOVE-01" } });
    assert.equal((await balance()).totals.donationIncome, initialIncome);
    const bankLine = await call("/statements", accountant, { body: { treasuryId: bank.id, amount: "1000.00", date, reference: "BANK-01" } });
    const report = await call("/reconciliation/" + bank.id, accountant);
    assert.equal(report.openStatementCount, 1);
    assert.equal(report.unmatchedStatementTotal, "1000.00");
    assert.equal(report.unmatchedLedgerTotal, "1000.00");
    const extra = await call("/statements", accountant, { body: { treasuryId: bank.id, amount: "25.00", date, reference: "UNMATCHED" } });
    const difference = await call("/reconciliation/" + bank.id, auditor);
    assert.equal(difference.difference, "25.00");
    assert.equal(difference.unmatchedStatementTotal, "1025.00");
    assert.equal(difference.unmatchedLedgerTotal, "1000.00");
    assert.equal((await call(`/statements/${extra.id}/candidates`, auditor)).count, 0);
    const movement = report.movements.find((row: { journal: { id: string } }) => row.journal.id === transfer.journalId);
    const candidates = await call(`/statements/${bankLine.id}/candidates`, accountant);
    assert.equal(candidates.items[0].id, movement.id);
    await call(`/statements/${bankLine.id}/match`, accountant, { body: { lineId: movement.id } });
    assert.equal((await call(`/statements/${bankLine.id}`, auditor)).line.journal.id, transfer.journalId);
    assert.equal((await call("/reconciliation/" + bank.id, accountant)).openMovementCount, 0);
    await call(`/journals/${transfer.journalId}/reverse`, finance, { body: { date, reason: "مطابقة قائمة" }, status: 409 });
    await call(`/statements/${bankLine.id}/unmatch`, accountant, { body: { reason: "تصحيح المطابقة" } });

    const reversed = await call(`/journals/${firstPaymentJournal}/reverse`, finance, { body: { date, reason: "تصحيح دفعة" } });
    const original = await call("/journals/" + firstPaymentJournal, auditor);
    assert.equal(original.reversal.id, reversed.id);
    assert.equal((await call("/journals/" + reversed.id, auditor)).reverses.id, firstPaymentJournal);
    assert.deepEqual(sum((await balance()).education), ["7000.00", "2000.00", "3500.00", "1500.00"]);
    await assert.rejects(db.journalLine.updateMany({ where: { journalId: original.id }, data: { credit: "1.00" } }));
    await assert.rejects(db.auditEvent.deleteMany({ where: { recordId: expenseId } }));
  });

  await t.test("posting rollback and closed-period boundary", async () => {
    const row = await call("/receipts", collector, { body: { ...receiptInput, pledgeId: undefined, reference: "ROLLBACK", amount: "500.00",
      allocations: [{ fundId: general.id, amount: "500.00", pooled: true }] } });
    await call(`/receipts/${row.id}/submit`, collector, { body: {} });
    const count = await db.journal.count();
    await db.$executeRawUnsafe(`CREATE FUNCTION test_block_post_audit() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.action = 'CONFIRMED' THEN RAISE EXCEPTION 'test injected failure'; END IF; RETURN NEW; END $$`);
    await db.$executeRawUnsafe('CREATE TRIGGER test_block_post_audit BEFORE INSERT ON "AuditEvent" FOR EACH ROW EXECUTE FUNCTION test_block_post_audit()');
    try {
      await call(`/receipts/${row.id}/confirm`, accountant, { body: {}, status: 500 });
    } finally {
      await db.$executeRawUnsafe('DROP TRIGGER test_block_post_audit ON "AuditEvent"');
      await db.$executeRawUnsafe('DROP FUNCTION test_block_post_audit()');
    }
    assert.equal(await db.journal.count(), count);
    assert.equal((await db.receipt.findUniqueOrThrow({ where: { id: row.id } })).status, "SUBMITTED");
    assert.deepEqual(sum((await balance()).general), ["3000.00", "100.00", "0.00", "2900.00"]);

    const period = await db.period.findFirstOrThrow();
    await call(`/periods/${period.id}/close`, finance, { body: { reason: "إقفال الفترة التجريبية" } });
    const denied = await call(`/receipts/${row.id}/confirm`, accountant, { body: {}, status: 409 });
    assert.equal(denied.error.code, "CLOSED_PERIOD");
    assert.equal(await db.journal.count(), count);
  });

  await t.test("HR self-service, direct-manager review, private evidence, and session controls", async () => {
    const leave = await call("/leave", employee, { body: { start: date, end: date, reason: "إجازة شخصية" } });
    const file = await evidence("/leave/" + leave.id, employee, "leave-proof.pdf");
    await call("/leave/" + leave.id, accountant, { status: 404 });
    await call("/attachments/" + file.id, accountant, { status: 404 });
    await call(`/leave/${leave.id}/review`, employee, { body: { action: "SUBMIT" } });
    await call(`/leave/${leave.id}/review`, hr, { body: { action: "APPROVE" }, status: 403 });
    await call(`/leave/${leave.id}/review`, approver, { body: { action: "RETURN", reason: "عدّل تاريخ الإجازة" } });
    await call(`/leave/${leave.id}/review`, employee, { body: { action: "SUBMIT" } });
    await call(`/leave/${leave.id}/review`, approver, { body: { action: "APPROVE" } });
    const detail = await call("/leave/" + leave.id, employee);
    assert.equal(detail.status, "APPROVED");
    assert(detail.events.some((event: { reason: string }) => event.reason === "عدّل تاريخ الإجازة"));
    const worker = await db.employee.findUniqueOrThrow({ where: { userId: employee.user.id } });
    const managerView = await call("/employees/" + worker.id, approver);
    assert.equal(managerView.email, undefined);
    assert.equal((await call("/employees/" + worker.id, hr)).email, "salma@example.invalid");
    await call("/auth/logout", employee, { body: {} });
    await call("/auth/me", employee, { status: 401 });
    await db.session.updateMany({ where: { userId: auditor.user.id }, data: { expiresAt: new Date(0) } });
    await call("/auth/me", auditor, { status: 401 });
  });

  await t.test("database-backed login rate limit returns a retry interval", async () => {
    const badLogin = () => fetch(base + "/auth/login", {
      method: "POST", headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify({ username: "unknown.test", password: "invalid test credential" }),
    });
    for (let attempt = 0; attempt < 10; attempt++) {
      const response = await badLogin();
      assert.equal(response.status, 401);
      await response.text();
    }
    const blocked = await badLogin();
    assert.equal(blocked.status, 429);
    assert.equal(blocked.headers.get("retry-after"), "900");
  });
});
