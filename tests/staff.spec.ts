import { mkdir } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import organization from "../organization.json" with { type: "json" };
import { expect, test, type Page } from "@playwright/test";

const passwords: Record<string, string> = JSON.parse(process.env.IHSAN_TEST_PASSWORDS ?? "{}");
const currency = new Intl.NumberFormat("ar-EG", { style: "currency", currency: "EGP", minimumFractionDigits: 2 });
const money = (value: number) => currency.format(value);


const evidenceDirectory = process.env.IHSAN_EVIDENCE_DIR;
async function screenshot(page: Page, filename: string) {
  if (!evidenceDirectory) return;
  await mkdir(evidenceDirectory, { recursive: true });
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(Array.from(document.images).filter(image => image.loading !== "lazy").map(image => image.decode()));
  });
  await page.screenshot({ path: resolve(evidenceDirectory, filename), animations: "disabled" });
}
async function printPdf(page: Page, filename: string) {
  if (evidenceDirectory) await mkdir(evidenceDirectory, { recursive: true });
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(Array.from(document.images, image => image.decode()));
  });
  const print = page.getByRole("button", { name: "طباعة المستند" });
  await page.emulateMedia({ media: "print" });
  try {
    await expect(print).toBeHidden();
    await expect(page.getByRole("navigation")).toHaveCount(0);
    const pdf = await page.pdf({
      path: evidenceDirectory ? resolve(evidenceDirectory, filename) : undefined,
      printBackground: true, preferCSSPageSize: true, tagged: true,
    });
    const box = pdf.toString("latin1").match(/\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)\]/);
    expect(Math.abs(Number(box?.[1]) - 595.28)).toBeLessThan(2);
    expect(Math.abs(Number(box?.[2]) - 841.89)).toBeLessThan(2);
    return pdf;
  } finally {
    await page.emulateMedia({ media: "screen" });
  }
}
async function checkBalance(page: Page, expected: [string, string, string], final = false) {
  const response = await page.request.get("/api/v1/reports/finance");
  expect(response.ok()).toBe(true);
  const report = await response.json();
  const education = report.funds.find((fund: { name: string }) => fund.name === "صندوق التعليم");
  expect([education.reserved, education.paid, education.available]).toEqual(expected);
  if (final) {
    expect(report.funds.find((fund: { name: string }) => fund.name === "الصندوق العام").available).toBe("3000.00");
    expect(report.totals.available).toBe("4500.00");
  }
}

async function signIn(page: Page, name: string) {
  const logout = page.getByRole("button", { name: "خروج", exact: true });
  const login = page.getByRole("heading", { name: "تسجيل الدخول" });
  await expect(logout.or(login).first()).toBeVisible();
  if (await logout.isVisible()) await logout.click();
  await login.waitFor();
  await page.getByLabel("اسم المستخدم", { exact: true }).fill(name + ".dev");
  await page.getByLabel("كلمة المرور", { exact: true }).fill(passwords[name + ".dev"]);
  await page.getByRole("button", { name: "تسجيل الدخول", exact: true }).click();
  await expect(logout).toBeVisible();
}

async function openDialog(page: Page, name: string) {
  await page.getByRole("button", { name, exact: true }).click();
  const dialog = page.getByRole("dialog", { includeHidden: false });
  await expect(dialog).toBeVisible();
  return dialog;
}
async function confirm(page: Page) {
  await page.getByRole("dialog").getByRole("button", { name: "تأكيد", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

async function apiWrite(page: Page, path: string, data: object, options: { method?: string; status?: number; key?: string } = {}) {
  const session = await (await page.request.get("/api/v1/auth/me")).json();
  const response = await page.request.fetch("/api/v1" + path, {
    method: options.method ?? "POST", data,
    headers: { Origin: process.env.APP_ORIGIN!, "X-CSRF-Token": session.csrf, "Idempotency-Key": options.key ?? randomUUID() },
  });
  const record = await response.json();
  expect(response.status(), `${path} ${record.error?.code ?? ""} ${record.error?.message ?? ""}`).toBe(options.status ?? 200);
  return record;
}

test("staff journey from Arabic receipt to two payments, evidence, and report drill-down", async ({ page }) => {
  test.setTimeout(145_000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  await expect(page).toHaveTitle(organization.name);
  await expect(page.getByText(organization.name, { exact: true })).toBeVisible();
  await screenshot(page, "login-desktop.png");
  await signIn(page, "fundraiser");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await page.getByRole("main").getByRole("link", { name: "تسجيل تحصيل", exact: true }).click();
  await page.getByLabel("المبلغ بالجنيه").fill("١٠٠٠٠");
  await page.getByLabel("الخزينة", { exact: true }).selectOption({ label: "الصندوق الرئيسي" });
  await page.getByLabel("مرجع التحصيل").fill("REC-EDU/2026-10K");
  await page.getByLabel("المتبرع", { exact: true }).selectOption({ label: "أحمد منصور" });
  await page.getByLabel("الحملة", { exact: true }).selectOption({ label: "مدرستي أولاً" });
  await page.getByLabel("تعليمات المتبرع الأصلية").fill("٧٠٠٠ جنيه للتعليم والباقي للصندوق العام");
  await page.getByLabel("الصندوق 1", { exact: true }).selectOption({ label: "صندوق التعليم" });
  await page.getByLabel("المبلغ الموزع 1", { exact: true }).fill("7000");
  await page.getByLabel("طريقة التخصيص 1").selectOption("direct");
  await page.getByRole("button", { name: "إضافة توزيع" }).click();
  await page.getByLabel("الصندوق 2", { exact: true }).selectOption({ label: "الصندوق العام" });
  await page.getByLabel("المبلغ الموزع 2", { exact: true }).fill("3000");
  await page.getByRole("button", { name: "حفظ التحصيل" }).click();
  await expect(page.getByRole("heading", { name: /تحصيل R-/ })).toBeVisible();
  const receipt = new URL(page.url()).pathname;
  await page.getByRole("link", { name: "معاينة طباعة الإيصال" }).click();
  await expect(page.getByRole("article", { name: "إيصال تحصيل" })).toContainText("المستند غير مرحّل");
  await expect(page.getByText(organization.name, { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "العودة إلى تفاصيل المستند" }).click();
  await expect(page).toHaveURL(new URL(receipt, process.env.APP_ORIGIN).href);
  await page.getByLabel("إضافة مستند").setInputFiles({ name: "support.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7\nBrowser fixture") });
  await page.getByRole("button", { name: "إرفاق", exact: true }).click();
  await expect(page.getByRole("link", { name: "support.pdf" })).toBeVisible();
  await openDialog(page, "إرسال إلى المالية");
  await confirm(page);
  await expect(page.getByRole("main").getByText("المالية · تأكيد التحصيل", { exact: true })).toBeVisible();

  await signIn(page, "accountant");
  await expect(page.getByRole("heading", { name: "تحصيلات تنتظر التأكيد" })).toBeVisible();
  await expect(page.getByRole("link", { name: "مراجعة التحصيلات وتأكيدها" })).toHaveAttribute("href", "/receipts/inbox");
  await expect(page.getByRole("main").getByRole("link", { name: "R-1" })).toBeVisible();
  await page.getByRole("main").getByRole("link", { name: "عرض الكل" }).click();
  await page.getByLabel("الصندوق", { exact: true }).selectOption({ label: "صندوق التعليم" });
  await page.getByRole("searchbox", { name: "بحث" }).fill("REC-EDU");
  await page.getByRole("button", { name: "بحث", exact: true }).click();
  await expect(page.getByRole("row").filter({ hasText: "R-1" })).toContainText("صندوق التعليم");
  await screenshot(page, "finance-inbox.png");
  await page.setViewportSize({ width: 1120, height: 380 });
  await page.getByRole("main").getByRole("link", { name: "R-1" }).scrollIntoViewIfNeeded();
  const originalScroll = await page.evaluate(() => window.scrollY);
  expect(originalScroll).toBeGreaterThan(0);
  await page.getByRole("main").getByRole("link", { name: "R-1" }).click();
  await page.getByRole("link", { name: "العودة إلى قائمة التأكيد" }).click();
  await expect(page.getByRole("searchbox", { name: "بحث" })).toHaveValue("REC-EDU");
  await expect(page.getByLabel("الصندوق", { exact: true }).locator("option:checked")).toHaveText("صندوق التعليم");
  await expect.poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - originalScroll)).toBeLessThanOrEqual(2);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole("main").getByRole("link", { name: "R-1" }).click();
  await openDialog(page, "تأكيد التحصيل");
  await confirm(page);
  await expect(page.getByRole("main").getByText("مؤكد", { exact: true }).first()).toBeVisible();

  await signIn(page, "operations");
  await page.getByRole("main").getByRole("link", { name: "طلب صرف جديد" }).click();
  await page.getByLabel("المشروع", { exact: true }).selectOption({ label: "دعم التعليم" });
  await page.getByLabel("المستفيد من الدفع").fill("مدرسة النيل");
  await page.getByLabel("غرض الصرف").fill("المصروفات المدرسية");
  await page.getByLabel("وصف البند 1").fill("رسوم التعليم");
  await page.getByLabel("مبلغ البند 1").fill("2000");
  // Real itemized request to exercise print pagination and repeated headings.
  for (let index = 2; index <= 36; index++) {
    await page.getByRole("button", { name: "إضافة بند", exact: true }).click();
    await page.getByLabel(`وصف البند ${index}`, { exact: true }).fill(`رسوم ملف تعليمي للطالب التجريبي EDU-${index} · الفصل الدراسي الأول`);
    await page.getByLabel(`مبلغ البند ${index}`, { exact: true }).fill("100");
  }
  await page.getByRole("button", { name: "حفظ طلب الصرف" }).click();
  await expect(page.getByRole("heading", { name: /طلب صرف E-/ })).toBeVisible();
  const expense = new URL(page.url()).pathname;
  await page.getByLabel("إضافة مستند").setInputFiles({ name: "school-request-demo.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7\nFictional school evidence") });
  await page.getByRole("button", { name: "إرفاق", exact: true }).click();
  await expect(page.getByRole("link", { name: "school-request-demo.pdf" })).toBeVisible();
  await openDialog(page, "إرسال للاعتماد");
  await confirm(page);
  await expect(page.getByText("المصروفات المدرسية", { exact: true })).toBeVisible();
  const authenticated = await page.request.get("/api/v1/auth/me");
  const { csrf } = await authenticated.json();
  const denied = await page.request.post("/api/v1" + expense + "/review", {
    headers: { Origin: process.env.APP_ORIGIN!, "X-CSRF-Token": csrf, "Idempotency-Key": randomUUID() },
    data: { action: "APPROVE" },
  });
  expect(denied.status()).toBe(403);
  expect((await denied.json()).error.code).toBe("SELF_APPROVAL");

  await signIn(page, "projectlead");
  await expect(page.getByRole("link", { name: /١ طلبات تنتظر اعتمادي/ })).toHaveAttribute("href", "/expenses/inbox");
  await page.getByRole("main").getByRole("link", { name: "E-1", exact: true }).click();
  const approval = await openDialog(page, "اعتماد الطلب");
  await expect(approval).toContainText("مدرسة النيل");
  await expect(approval.getByRole("link", { name: "school-request-demo.pdf" })).toBeVisible();
  await expect(approval.getByRole("row").filter({ hasText: "صندوق التعليم" })).toContainText(money(7000));
  await screenshot(page, "approval-dialog.png");
  await confirm(page);
  await expect(page.getByRole("main").getByText("معتمد", { exact: true }).first()).toBeVisible();

  await signIn(page, "accountant");
  await page.goto(expense);
  let dialog = await openDialog(page, "حجز التمويل");
  await dialog.getByLabel("صندوق التمويل 1").selectOption({ label: "صندوق التعليم" });
  await expect(dialog.getByRole("option", { name: /تحصيل R-1/ })).toHaveCount(1);
  await dialog.getByLabel("مصدر التمويل 1").selectOption({ label: `تحصيل R-1 · ${money(7000)} متاح` });
  await dialog.getByLabel("المبلغ المحجوز 1").fill("5500");
  await confirm(page);
  await expect(page.getByRole("main").getByRole("link", { name: "R-1" })).toHaveAttribute("href", new RegExp(receipt + "#allocation-"));
  await checkBalance(page, ["5500.00", "0.00", "1500.00"]);

  async function pay(amount: string, reference: string) {
    dialog = await openDialog(page, "بدء دفعة يدوية");
    await dialog.getByLabel("مبلغ الدفعة").fill(amount);
    await dialog.getByLabel("مصدر الدفع").selectOption({ label: "الصندوق الرئيسي" });
    await confirm(page);
    dialog = await openDialog(page, "إثبات الدفع");
    await dialog.getByLabel("مرجع الدفع").fill(reference);
    await confirm(page);
    const payment = page.locator("details.payment").filter({ hasText: money(Number(amount)) });
    await expect(payment.getByText("مثبت", { exact: true }).first()).toBeVisible();
    await payment.locator("summary").click();
    await expect(payment.getByText(reference, { exact: true })).toBeVisible();
    return payment;
  }
  const firstPayment = await pay("2000", "PAY-EDU/2026-0001");
  await checkBalance(page, ["3500.00", "2000.00", "1500.00"]);
  await expect(page.getByRole("main").getByText(money(3500), { exact: true }).first()).toBeVisible();
  await pay("3500", "PAY-EDU/2026-0002");
  await checkBalance(page, ["0.00", "5500.00", "1500.00"], true);
  await expect(page.getByRole("main").getByText(money(5500), { exact: true }).first()).toBeVisible();

  await page.evaluate(() => window.scrollTo(0, 0));
  await screenshot(page, "expense-detail.png");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expect(page.getByRole("heading", { name: /طلب صرف E-/ })).toBeVisible();
  await screenshot(page, "expense-mobile.png");
  await page.setViewportSize({ width: 1440, height: 1000 });
  const voucherPath = await firstPayment.getByRole("link", { name: "معاينة طباعة سند الصرف" }).getAttribute("href");
  await firstPayment.getByRole("link", { name: "معاينة طباعة سند الصرف" }).click();
  await expect(page.getByRole("heading", { name: "سند صرف" })).toBeVisible();
  await expect(page.locator(".print-sheet bdi[dir=ltr]").filter({ hasText: "PAY-EDU/2026-0001" })).toBeVisible();
  await expect(page.locator(".print-sheet")).toContainText("EDU-36");
  await screenshot(page, "voucher-preview.png");
  const voucher = await printPdf(page, "voucher-a4.pdf");
  expect((voucher.toString("latin1").match(/\/Type\s*\/Page\b/g) ?? []).length).toBeGreaterThan(1);
  await page.getByRole("link", { name: "العودة إلى تفاصيل المستند" }).click();

  await page.getByRole("main").getByRole("link", { name: "R-1", exact: true }).click();
  await expect(page.locator("#allocations tr[id]").first()).toBeInViewport();
  await expect(page.getByRole("link", { name: "المصروفات المدرسية" })).toHaveAttribute("href", expense);
  await expect(page.getByRole("main").getByText(/PAY-EDU\/2026-0001/)).toBeVisible();
  await expect(page.getByRole("link", { name: "support.pdf" })).toBeVisible();
  await page.getByRole("link", { name: "معاينة طباعة الإيصال" }).click();
  await expect(page.getByRole("heading", { name: "إيصال تحصيل" })).toBeVisible();
  await expect(page.locator(".print-sheet bdi[dir=ltr]").filter({ hasText: "REC-EDU/2026-10K" })).toBeVisible();
  const printedReceipt = await printPdf(page, "receipt-a4.pdf");
  expect((printedReceipt.toString("latin1").match(/\/Type\s*\/Page\b/g) ?? []).length).toBe(1);
  await page.getByRole("link", { name: "العودة إلى تفاصيل المستند" }).click();
  await signIn(page, "auditor");
  await page.getByRole("navigation", { name: "مساحة العمل" }).getByRole("link", { name: "الأرصدة والتقارير" }).click();
  const education = page.getByRole("row").filter({ hasText: "صندوق التعليم" });
  await expect(education).toContainText(money(1500));
  await expect(education).toContainText(money(5500));
  await education.getByRole("link", { name: /متاح للصرف/ }).click();
  await expect(page.getByRole("heading", { name: "حركات الحجز" })).toBeVisible();
  await expect(page.getByRole("link", { name: /E-1.*المصروفات المدرسية/ })).toHaveAttribute("href", expense + "#expense-funding");
  await page.getByRole("link", { name: "القيود المحاسبية", exact: true }).click();
  await expect(page.getByRole("heading", { name: "القيود المحاسبية" })).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: "J-1", exact: true })).toBeVisible();
  await page.getByRole("main").getByRole("link", { name: "J-1", exact: true }).click();
  await expect(page.getByRole("main").getByRole("link", { name: "R-1", exact: true })).toHaveAttribute("href", receipt);
  await page.getByRole("main").getByRole("link", { name: "R-1", exact: true }).click();
  await expect(page.getByRole("link", { name: "support.pdf" })).toBeVisible();
  await page.getByRole("link", { name: "المصروفات المدرسية" }).click();
  await expect(page.getByRole("link", { name: "school-request-demo.pdf" })).toBeVisible();
  await expect(page.getByText("خالد حسن", { exact: false }).last()).toBeVisible();
  await expect(page.getByRole("button", { name: "حجز التمويل" })).toHaveCount(0);
  await page.getByRole("link", { name: "سجل الاعتماد والأحداث" }).click();
  await screenshot(page, "auditor-trace.png");

  await signIn(page, "accountant");
  await page.getByRole("navigation", { name: "مساحة العمل" }).getByRole("link", { name: "تحويل بين الخزائن" }).click();
  dialog = await openDialog(page, "تسجيل تحويل داخلي");
  await dialog.getByLabel("الخزينة المصدر").selectOption({ label: "الصندوق الرئيسي" });
  await dialog.getByLabel("الخزينة الوجهة").selectOption({ label: "الحساب البنكي المحلي" });
  await dialog.getByLabel("المبلغ", { exact: true }).fill("500");
  await dialog.getByLabel("المرجع", { exact: true }).fill("BROWSER-TRANSFER");
  await confirm(page);
  await expect(page.getByRole("heading", { name: /القيد J-/ })).toBeVisible();

  await page.getByRole("navigation", { name: "مساحة العمل" }).getByRole("link", { name: "التسوية البنكية" }).click();
  dialog = await openDialog(page, "إدخال حركة كشف");
  await dialog.getByLabel("المبلغ الموقّع").fill("500");
  await dialog.getByLabel("مرجع الكشف").fill("BROWSER-BANK");
  await confirm(page);
  await page.getByRole("link", { name: "BROWSER-BANK" }).click();
  await openDialog(page, "مطابقة الحركة");
  await confirm(page);
  await expect(page.getByRole("main").getByRole("link", { name: "J-4", exact: true })).toBeVisible();

  await signIn(page, "financelead");
  await page.goto(expense);
  const payment = page.locator("details.payment").filter({ hasText: money(2000) });
  await payment.locator("summary").click();
  await payment.getByRole("link", { name: "J-2", exact: true }).click();
  dialog = await openDialog(page, "عكس القيد");
  await dialog.getByLabel("سبب العكس").fill("تصحيح سند تجريبي");
  await confirm(page);
  await page.goto(voucherPath!);
  await expect(page.locator(".print-sheet")).toContainText("مستند معكوس");
  await expect(page.locator(".print-sheet")).toContainText("تصحيح سند تجريبي");
});

test("employee submits leave for a directly linked manager", async ({ page }) => {
  await page.goto("/");
  await signIn(page, "employee");
  await page.getByRole("main").getByRole("link", { name: "طلب إجازة جديد" }).click();
  await page.getByLabel("سبب الطلب").fill("إجازة في المسار التجريبي");
  await page.getByRole("button", { name: "حفظ طلب الإجازة" }).click();
  await expect(page.getByRole("heading", { name: /طلب إجازة L-/ })).toBeVisible();
  const leave = new URL(page.url()).pathname;
  await openDialog(page, "إرسال للمدير");
  await confirm(page);
  await expect(page.getByRole("main").getByText("مقدّم", { exact: true }).first()).toBeVisible();
  await signIn(page, "projectlead");
  await page.getByRole("navigation", { name: "مساحة العمل" }).getByRole("link", { name: "إجازات تنتظر مراجعتي" }).click();
  await page.getByRole("main").getByRole("link", { name: "L-1", exact: true }).click();
  const review = new URL(leave, process.env.APP_ORIGIN);
  review.searchParams.set("fromInbox", "1");
  await expect(page).toHaveURL(review.href);
  await openDialog(page, "اعتماد الإجازة");
  await confirm(page);
  await expect(page.getByRole("main").getByText("معتمد", { exact: true }).first()).toBeVisible();
  await page.getByRole("link", { name: "العودة إلى طلبات الإجازة" }).click();
  await expect(page).toHaveURL(new URL("/leave/inbox", process.env.APP_ORIGIN).href);
});

test("mobile Arabic login keeps the full official name and visible keyboard focus", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.getByText(organization.name, { exact: true })).toBeVisible();
  await expect(page.getByRole("img", { name: "شعار أمة الإحسان" })).toBeVisible();
  await expect(page.getByRole("button", { name: "تسجيل الدخول", exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const username = page.getByLabel("اسم المستخدم", { exact: true });
  await page.keyboard.press("Tab");
  await expect(username).toBeFocused();
  const password = page.getByLabel("كلمة المرور", { exact: true });
  await page.getByRole("button", { name: "إظهار كلمة المرور" }).click();
  await expect(password).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "إخفاء كلمة المرور" }).click();
  await expect(password).toHaveAttribute("type", "password");

  const finance = page.getByRole("button", { name: "المالية والمراجعة", exact: true });
  await finance.click();
  await expect(finance).toHaveAttribute("aria-pressed", "true");
  const cards = page.locator("#demo-accounts").getByRole("button");
  await expect(cards).toHaveCount(3);
  await expect(cards.filter({ hasText: "يوسف محمود" })).toBeVisible();
  await page.getByRole("button", { name: "الكل (11)", exact: true }).click();
  await expect(cards).toHaveCount(11);
  await screenshot(page, "login-mobile.png");
});

test("demo selection opens each role and switching clears the former session and history", async ({ page }) => {
  const accounts = [
    ["عمارة محمد", "مسؤول النظام", "حسابات المستخدمين"],
    ["مريم ناصر", "مسؤول تنمية الموارد", "المتبرعون"],
    ["يوسف محمود", "محاسب", "تحصيلات تنتظر التأكيد"],
    ["هبة عادل", "مدير المالية", "طلبات تنتظر اعتمادي"],
    ["نور أحمد", "مقدم طلبات العمليات", "طلب صرف جديد"],
    ["خالد حسن", "مدير مشروع", "طلبات تنتظر اعتمادي"],
    ["منى أمين", "مسؤول الموارد البشرية", "الموظفون"],
    ["سلمى عاطف", "موظف", "ملفي الوظيفي"],
    ["طارق سعد", "المدير التنفيذي", "ملخص الأرصدة"],
    ["ليلى فؤاد", "مراجع مالي", "السجل المالي"],
    ["ريم حمدي", "مسؤول إدارة الحالات وتسجيل المستفيدين", "ملفات الحالات"],
  ];
  const chooser = page.getByRole("heading", { name: "اختر حسابًا لتجربة النظام" });
  const switchAccount = page.getByRole("button", { name: "تبديل الحساب" });
  await page.goto("/");
  for (const [name, role, link] of accounts) {
    await page.getByRole("button", { name: name + " — " + role, exact: true }).click();
    await expect(page.getByRole("heading", { name: "مرحباً، " + name })).toBeVisible();
    await expect(page.getByRole("navigation").getByRole("link", { name: link, exact: true })).toBeVisible();
    await switchAccount.click();
    await expect(chooser).toBeVisible();
  }

  await page.getByRole("button", { name: "عمارة محمد — مسؤول النظام", exact: true }).click();
  await page.getByRole("navigation").getByRole("link", { name: "حسابات المستخدمين" }).click();
  await expect(page.getByRole("heading", { name: "حسابات المستخدمين" })).toBeVisible();
  const [adminCookie] = await page.context().cookies();
  await page.reload();
  await expect(page.getByRole("heading", { name: "حسابات المستخدمين" })).toBeVisible();
  await switchAccount.click();
  await expect(chooser).toBeVisible();
  await page.getByRole("button", { name: "سلمى عاطف — موظف", exact: true }).click();
  await expect(page.getByRole("heading", { name: "مرحباً، سلمى عاطف" })).toBeVisible();
  await page.goBack();
  await expect(page.locator(".topbar").getByText("سلمى عاطف", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "حسابات المستخدمين" })).toHaveCount(0);
  await page.goto("/users");
  await expect(page.getByRole("heading", { name: "الصفحة غير متاحة" })).toBeVisible();
  expect((await page.request.get("/api/v1/users")).status()).toBe(403);
  expect((await page.request.get("/api/v1/auth/me", {
    headers: { Cookie: adminCookie.name + "=" + adminCookie.value },
  })).status()).toBe(401);
  await page.getByRole("button", { name: "خروج", exact: true }).click();
  await expect(chooser).toBeVisible();
  expect((await page.request.get("/api/v1/auth/me")).status()).toBe(401);
});

test("Arabic case registry and project delivery stay connected to the report", async ({ page }) => {
  test.setTimeout(145_000);
  await page.goto("/");
  await signIn(page, "cases");
  const queue = page.locator("section").filter({ has: page.getByRole("heading", { name: "محتاج إجراء مني" }) });
  const empty = queue.getByText("لا توجد إجراءات مطلوبة منك حاليًا", { exact: true });
  await expect(empty).toBeVisible();
  await expect(page.locator("section").filter({ has: page.getByRole("heading", { name: "عمليات متكررة" }) })
    .getByRole("link", { name: "ملفات الحالات" })).toHaveAttribute("href", "/cases");

  const denied = "**/api/v1/case-work-queue";
  await page.route(denied, route => route.fulfill({ status: 403, json: { error: { code: "FORBIDDEN", message: "لا توجد صلاحية" } } }));
  await page.reload();
  await expect(queue.getByRole("alert")).toHaveText("لا توجد صلاحية لعرض مهام إدارة الحالات.");
  await expect(empty).toHaveCount(0);
  await page.unroute(denied);

  await page.route(denied, route => route.abort("internetdisconnected"));
  await page.reload();
  await expect(queue.getByRole("alert")).toHaveText("تعذّر الاتصال لتحميل مهام إدارة الحالات.");
  await expect(empty).toHaveCount(0);
  await page.unroute(denied);
  await queue.getByRole("button", { name: "إعادة المحاولة" }).click();
  await expect(empty).toBeVisible();

  await page.getByRole("main").getByRole("link", { name: "إضافة حالة", exact: true }).click();
  await page.getByLabel("اسم ملف المتابعة", { exact: true }).fill("أسرة اختبار المتصفح");
  await page.getByLabel("المنطقة", { exact: true }).fill("منطقة اختبار المتصفح");
  await page.getByLabel("اسم أول فرد في الأسرة").fill("مستفيدة اختبار المتصفح");
  await page.getByRole("button", { name: "فحص السجلات المحتملة" }).click();
  await expect(page.getByRole("heading", { name: "مراجعة السجل السابق" })).toBeVisible();
  await page.getByRole("button", { name: "إنشاء الملف" }).click();
  const title = page.getByRole("heading", { name: /ملف الحالة CASE-/ });
  await expect(title).toBeVisible();
  const code = (await title.textContent())!.match(/CASE-\d{4}-\d+/)![0];
  const casePath = new URL(page.url()).pathname;
  const currentDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", dateStyle: "short" }).format(new Date());
  await page.goto("/");
  await queue.getByRole("link", { name: "تحديث البحث وخطة التدخل" }).click();
  await expect(page).toHaveURL(new URL(casePath + "#case-research", process.env.APP_ORIGIN).href);

  let dialog = await openDialog(page, "تحديث البحث وخطة التدخل");
  await dialog.getByLabel("تاريخ البحث").fill(currentDate);
  await dialog.getByLabel("الباحث").selectOption({ label: "ريم حمدي" });
  await dialog.getByLabel("الاحتياجات", { exact: true }).fill("دعم تعليمي");
  await dialog.getByLabel("خطة التدخل", { exact: true }).fill("جلسة تعليمية ومتابعتها");
  await dialog.getByLabel("موعد المتابعة", { exact: true }).fill(currentDate);
  await confirm(page);
  dialog = await openDialog(page, "فتح الملف بعد البحث");
  await dialog.getByLabel("سبب تغيير الحالة").fill("تمت مراجعة البحث");
  await confirm(page);

  await page.goto("/");
  await queue.getByRole("link", { name: "متابعة مستحقة" }).click();
  await expect(page).toHaveURL(new URL(casePath + "#case-followups", process.env.APP_ORIGIN).href);
  await expect(page.getByRole("heading", { name: "المتابعات والنتائج" })).toBeVisible();
  dialog = await openDialog(page, "إضافة متابعة");
  await dialog.getByLabel("نوع المتابعة").selectOption("VISIT");
  await dialog.getByLabel("ملخص ما حصل").fill("تمت زيارة الأسرة ومراجعة الاحتياج التعليمي");
  await dialog.getByLabel("النتيجة", { exact: true }).fill("الاحتياج موثق");
  await dialog.getByLabel("الخطوة القادمة", { exact: true }).fill("الاتصال بالأسرة الأسبوع المقبل");
  const later = new Date(currentDate + "T12:00:00Z");
  later.setUTCDate(later.getUTCDate() + 7);
  await dialog.getByLabel("موعد المتابعة القادمة").fill(later.toISOString().slice(0, 10));
  await dialog.getByLabel("مرفق المتابعة الاختياري").setInputFiles({ name: "visit-proof.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7\nvisit") });
  await confirm(page);
  await expect(page.getByRole("cell", { name: "زيارة", exact: true })).toBeVisible();
  await expect(page.getByText("لا توجد خدمات مسجلة.")).toBeVisible();
  const earlier = new Date(currentDate + "T12:00:00Z");
  earlier.setUTCDate(earlier.getUTCDate() - 1);
  await apiWrite(page, casePath + "/followups", { kind: "CALL", happenedOn: earlier.toISOString().slice(0, 10),
    summary: "اتصال تاريخي", outcome: "MONITORING", result: "تأكيد العنوان", nextStep: "خطة سابقة", nextOn: currentDate });
  await page.reload();
  await expect(page.getByRole("heading", { name: /ملف الحالة CASE-/ })).toBeVisible();
  const caseData = await (await page.request.get("/api/v1" + casePath)).json();
  expect(caseData.followups.map((row: { kind: string }) => row.kind)).toEqual(["VISIT", "CALL"]);
  expect(caseData.nextStep).toBe("الاتصال بالأسرة الأسبوع المقبل");
  expect(caseData.followups[0].attachments).toHaveLength(1);
  await page.goto("/");
  await queue.getByRole("link", { name: "متابعة قادمة" }).click();
  await expect(page).toHaveURL(new URL(casePath + "#case-followups", process.env.APP_ORIGIN).href);
  dialog = await openDialog(page, "إحالة إلى مشروع");
  await dialog.getByLabel("المستفيد المقصود").selectOption({ label: "مستفيدة اختبار المتصفح" });
  await dialog.getByLabel("البرنامج", { exact: true }).selectOption({ label: "برنامج التعليم" });
  await dialog.getByLabel("المشروع", { exact: true }).selectOption({ label: "دعم التعليم · الدعم التعليمي" });
  await dialog.getByLabel("سبب الإحالة لإدارة الحالات").fill("تقديم جلسة دعم");
  await confirm(page);
  await expect(page.getByText("لا توجد خدمات مسجلة.")).toBeVisible();
  const referred = (await (await page.request.get("/api/v1" + casePath)).json()).referrals[0];

  await signIn(page, "operations");
  await page.goto("/service-catalog");
  dialog = await openDialog(page, "إضافة نوع خدمة");
  await dialog.getByLabel("اسم نوع الخدمة").fill("جلسة تعليمية من الدليل");
  await dialog.getByLabel("وحدة القياس").fill("جلسة");
  await dialog.getByLabel("المشروعات التي تقدم الخدمة").selectOption({ label: "دعم التعليم" });
  await confirm(page);
  await expect(page.getByRole("cell", { name: "جلسة تعليمية من الدليل" })).toBeVisible();

  await signIn(page, "projectlead");
  expect((await page.request.get("/api/v1" + casePath)).status()).toBe(403);
  expect((await page.request.get("/api/v1/attachments/" + caseData.followups[0].attachments[0].id)).status()).toBe(404);
  await page.goto("/case-referrals");
  await page.getByRole("link", { name: code }).click();
  await openDialog(page, "قبول الإحالة");
  await confirm(page);
  dialog = await openDialog(page, "تسجيل تقديم الخدمة");
  await dialog.getByLabel("نوع الخدمة من الدليل").selectOption({ label: "جلسة تعليمية من الدليل · جلسة" });
  await dialog.getByLabel("نتيجة تقديم الخدمة").fill("تم تقديم الجلسة");
  const writes: { data: object; key?: string }[] = [];
  page.on("request", request => {
    if (request.method() === "POST" && request.url().endsWith("/deliveries")) {
      writes.push({ data: request.postDataJSON(), key: request.headers()["idempotency-key"] });
    }
  });
  await confirm(page);
  await expect(page.getByRole("cell", { name: "جلسة تعليمية من الدليل" })).toBeVisible();
  expect(writes[0]?.key).toBeTruthy();
  await apiWrite(page, "/case-referrals/" + referred.id + "/deliveries", writes[0].data, { key: writes[0].key });
  await page.goto("/projects/" + referred.project.id);
  const serviceRow = page.getByRole("row").filter({ hasText: "جلسة تعليمية من الدليل" });
  await expect(serviceRow).toHaveCount(1);
  await expect(serviceRow.getByRole("cell", { name: "١", exact: true }).first()).toBeVisible();

  await signIn(page, "operations");
  await page.goto("/service-catalog");
  await openDialog(page, "تعطيل نوع الخدمة");
  await confirm(page);
  await expect(page.getByRole("cell", { name: "معطّل" })).toBeVisible();

  await signIn(page, "cases");
  await page.goto(casePath);
  await expect(page.getByRole("cell", { name: "جلسة تعليمية من الدليل" })).toHaveCount(1);
  await page.goto("/case-reports");
  await page.getByLabel("كود الحالة", { exact: true }).fill(code);
  await page.getByRole("button", { name: "تطبيق الفلاتر" }).click();
  const deliveries = page.getByRole("button", { name: "تتبع عمليات تقديم الخدمة" });
  await expect(deliveries).toHaveText("١");
  await deliveries.click();
  await expect(page.getByRole("link", { name: code })).toBeVisible();
});

test("a well project keeps collected funding, stages and expenditure separate", async ({ page: operationsPage, browser }) => {
  test.setTimeout(175_000);
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", dateStyle: "short" }).format(new Date());
  const name = "بئر النور التجريبي";
  const secondName = "بئر لإيصال مشترك";
  const sessions = new Map([["operations", operationsPage]]);
  async function role(name: string) {
    const existing = sessions.get(name);
    if (existing) return existing;
    const staffPage = await browser.newPage({ baseURL: process.env.APP_ORIGIN });
    sessions.set(name, staffPage);
    await staffPage.goto("/");
    await signIn(staffPage, name);
    return staffPage;
  }
  try {
    let page = operationsPage;
    await page.goto("/");
    await signIn(page, "operations");
    await page.getByRole("main").getByRole("link", { name: "مشروع جديد", exact: true }).click();
    const form = page.getByRole("main");
    await form.getByLabel("اسم المشروع", { exact: true }).fill(name);
    await form.getByLabel("كود المشروع").fill("WELL-NOUR");
    await form.getByLabel("البرنامج ومجال العمل").selectOption("relief-water");
    const leadId = (await form.getByLabel("مسؤول المشروع", { exact: true }).selectOption({ label: "خالد حسن" }))[0];
    await form.getByLabel("الموقع", { exact: true }).fill("قرية النور");
    await form.getByLabel("موعد الإنجاز المتوقع").fill(date);
    await form.getByLabel("المستهدف التمويلي بالجنيه").fill("200000");
    await form.getByLabel("وصف مختصر").fill("تجهيز بئر لخدمة قرية النور");
    await form.getByLabel("استخدام قالب مراحل البئر").check();
    await form.getByRole("button", { name: "حفظ المشروع" }).click();
    await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
    await expect(page.getByText("WELL-NOUR", { exact: true })).toBeVisible();
    const wellPath = new URL(page.url()).pathname;
    const wellId = wellPath.split("/").pop()!;
    const noTarget = await apiWrite(page, "/project-directory", { name: secondName, code: "WELL-SPLIT", draft: false, fieldId: "relief-water", leadId,
      purpose: "الجزء الثاني من الإيصال", location: "الموقع الثاني", endDate: date });
    const draft = await apiWrite(page, "/project-directory", { name: "مسودة اختبار", code: "DRAFT-WELL", draft: true });
    await page.goto("/projects/" + draft.id);
    await expect(page.getByText("لم يُحدد مستهدف تمويلي")).toBeVisible();

    page = await role("fundraiser");
    await apiWrite(page, "/pledges", { amount: "20000.00", projectId: wellId, date });
    await page.goto("/receipts/new");
    await page.getByLabel("المبلغ بالجنيه").fill("190000");
    const treasuryId = (await page.getByLabel("الخزينة", { exact: true }).selectOption({ label: "الصندوق الرئيسي" }))[0];
    await page.getByLabel("مرجع التحصيل").fill("DEMO-WELL-SPLIT");
    const fundId = (await page.getByLabel("الصندوق 1", { exact: true }).selectOption({ label: "الصندوق العام" }))[0];
    await page.getByLabel("المبلغ الموزع 1").fill("140000");
    await page.getByLabel("المشروع المخصص 1").selectOption({ label: name });
    await expect(page.getByLabel("طريقة التخصيص 1")).toHaveValue("direct");
    await page.getByRole("button", { name: "إضافة توزيع" }).click();
    await page.getByLabel("الصندوق 2", { exact: true }).selectOption(fundId);
    await page.getByLabel("المبلغ الموزع 2").fill("50000");
    await page.getByLabel("المشروع المخصص 2").selectOption({ label: secondName });
    await page.getByRole("button", { name: "حفظ التحصيل" }).click();
    await expect(page).toHaveURL(/\/receipts\/(?!new)[^/]+$/);
    const receiptPath = new URL(page.url()).pathname;
    await apiWrite(page, receiptPath + "/submit", {});
    const toReverse = await apiWrite(page, "/receipts", { date, amount: "10000.00", method: "CASH", treasuryId, reference: "DEMO-WELL-REVERSE",
      allocations: [{ fundId, projectId: wellId, pooled: false, amount: "10000.00" }] });
    await apiWrite(page, "/receipts/" + toReverse.id + "/submit", {});

    page = await role("accountant");
    const confirmKey = randomUUID();
    const receipt = await apiWrite(page, receiptPath + "/confirm", {}, { key: confirmKey });
    expect(await apiWrite(page, receiptPath + "/confirm", {}, { key: confirmKey })).toEqual(receipt);
    const reversedReceipt = await apiWrite(page, "/receipts/" + toReverse.id + "/confirm", {});
    const allocations = (await (await page.request.get("/api/v1" + receiptPath)).json()).allocations;
    expect(allocations.map((row: { amount: string }) => row.amount).sort()).toEqual(["140000.00", "50000.00"]);

    page = await role("director");
    await page.goto(wellPath);
    await expect(page.getByRole("progressbar", { name: "نسبة المحصّل من المستهدف" })).toHaveAttribute("value", "75");
    await expect(page.getByText(money(200000), { exact: true })).toBeVisible();
    await expect(page.getByText(money(50000), { exact: true })).toBeVisible();
    await expect(page.getByText(money(20000), { exact: true })).toHaveCount(2);
    await expect(page.getByText(money(150000), { exact: true }).first()).toBeVisible();
    page = await role("accountant");
    await page.goto(wellPath);
    const funding = page.locator("section").filter({ has: page.getByRole("heading", { name: "جمعنا كام من كام؟", exact: true }) }).last();
    await funding.getByRole("link", { name: money(150000) }).click();
    await expect(page).toHaveURL(/kind=COLLECTED/);
    await expect(page.getByText(money(140000), { exact: true })).toBeVisible();
    await page.goto("/projects/" + noTarget.id);
    await expect(page.getByText("لم يُحدد مستهدف تمويلي")).toBeVisible();
    const secondSummary = await (await page.request.get("/api/v1/project-directory/" + noTarget.id)).json();
    expect(secondSummary.collected).toBe("50000.00");

    page = await role("financelead");
    await apiWrite(page, "/journals/" + reversedReceipt.journalId + "/reverse", { date, reason: "تصحيح التحصيل التجريبي" });

    page = await role("projectlead");
    await page.getByRole("link", { name: "تحديث مشروعاتي" }).click();
    await page.getByRole("link", { name }).click();
    await expect(page).toHaveURL(new RegExp(wellPath));
    await expect(page.getByRole("progressbar")).toHaveAttribute("value", "70");
    await expect(page.getByText(money(60000), { exact: true })).toBeVisible();
    const phaseData = await (await page.request.get("/api/v1/project-progress/" + wellId)).json();
    expect(phaseData.stages).toHaveLength(7);
    const site = phaseData.stages.find((row: { name: string }) => row.name === "معاينة واختيار الموقع");
    const phase = page.locator(".phase-detail").filter({ hasText: "معاينة واختيار الموقع" });
    await phase.locator("summary").click();
    await phase.getByRole("button", { name: "تحديث المرحلة" }).click();
    let dialog = page.getByRole("dialog");
    await dialog.getByLabel("حالة المرحلة").selectOption("COMPLETED");
    await confirm(page);
    await expect(phase.locator("summary")).toContainText("مكتملة");
    const stale = await apiWrite(page, "/project-stages/" + site.id, { name: site.name, version: site.version, state: "IN_PROGRESS" },
      { method: "PATCH", status: 409 });
    expect(stale.error.message).toContain("آخر تعديل");
    dialog = await openDialog(page, "إضافة تحديث");
    await dialog.getByLabel("المرحلة المرتبطة").selectOption({ label: site.name });
    const update = "تمت معاينة الموقع، وننتظر مستند إتاحة الأرض";
    await dialog.getByLabel("آخر تطور").fill(update);
    await dialog.getByLabel("الخطوة القادمة", { exact: true }).fill("استلام مستند إتاحة الأرض");
    await dialog.getByLabel("موعد الخطوة القادمة").fill(date);
    await confirm(page);

    page = await role("director");
    await page.goto(wellPath);
    await page.reload();
    await expect(page.getByText(update, { exact: true })).toBeVisible();
    await expect(page.getByText("استلام مستند إتاحة الأرض", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("خالد حسن", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("اكتملت ١ من ٧ مراحل")).toBeVisible();
    await expect(page.getByRole("progressbar")).toHaveAttribute("value", "70");

    page = await role("sysadmin");
    await apiWrite(page, "/approval-rules", { projectId: wellId, userId: leadId, limit: "10000.00" });
    const otherLogin = { name: "مسؤول مشروع مستقل", username: "other-project-test", password: randomUUID() + "Aa1!", role: "PROJECT_LEAD" };
    await apiWrite(page, "/users", otherLogin);
    page = await browser.newPage({ baseURL: process.env.APP_ORIGIN });
    sessions.set("other", page);
    await page.goto("/");
    await page.getByLabel("اسم المستخدم", { exact: true }).fill(otherLogin.username);
    await page.getByLabel("كلمة المرور", { exact: true }).fill(otherLogin.password);
    await page.getByRole("button", { name: "تسجيل الدخول", exact: true }).click();
    await expect(page.getByRole("button", { name: "خروج", exact: true })).toBeVisible();
    expect((await page.request.get("/api/v1/project-progress/" + wellId)).status()).toBe(404);
    await apiWrite(page, "/project-stages/" + site.id, { name: site.name, version: site.version + 1, state: "COMPLETED" },
      { method: "PATCH", status: 404 });

    page = await role("operations");
    const purpose = "معاينة وتجهيز بئر النور";
    const expense = await apiWrite(page, "/expenses", { projectId: wellId, payee: "مورد اختبار", purpose,
      lines: [{ description: purpose, amount: "5000.00" }] });
    await apiWrite(page, "/expenses/" + expense.id + "/review", { action: "SUBMIT" });
    page = await role("projectlead");
    await page.goto("/");
    await expect(page.getByRole("link", { name: /طلبات تنتظر اعتمادي/ }).first()).toBeVisible();
    await apiWrite(page, "/expenses/" + expense.id + "/review", { action: "APPROVE" });

    page = await role("accountant");
    await page.goto("/");
    await expect(page.getByRole("link", { name: "مراجعة التحصيلات وتأكيدها", exact: true })).toBeVisible();
    const rightShare = allocations.find((row: { projectId: string }) => row.projectId === wellId);
    const wrongShare = allocations.find((row: { projectId: string }) => row.projectId === noTarget.id);
    const reservePath = "/expenses/" + expense.id + "/reserve";
    await apiWrite(page, reservePath, { choices: [{ fundId, allocationId: wrongShare.id, amount: "5000.00" }] }, { status: 422 });
    await apiWrite(page, reservePath, { choices: [{ fundId, allocationId: rightShare.id, amount: "5000.00" }] });
    const payment = await apiWrite(page, "/expenses/" + expense.id + "/payments", { treasuryId, method: "CASH", amount: "5000.00" });
    const paymentKey = randomUUID();
    const paymentBody = { action: "POST", date, reference: "DEMO-WELL-5000" };
    const posted = await apiWrite(page, "/payments/" + payment.id + "/decision", paymentBody, { key: paymentKey });
    expect(await apiWrite(page, "/payments/" + payment.id + "/decision", paymentBody, { key: paymentKey })).toEqual(posted);

    page = await role("director");
    await page.goto(wellPath);
    await expect(page.getByRole("progressbar")).toHaveAttribute("value", "70");
    const summary = await (await page.request.get("/api/v1/project-directory/" + wellId)).json();
    expect(summary.collected).toBe("140000.00");
    expect(summary.totals).toMatchObject({ paid: "5000.00", reserved: "0.00", available: "135000.00" });
    await expect(page.getByText(money(135000), { exact: true }).first()).toBeVisible();
    const steps = page.getByRole("list", { name: "مراحل التنفيذ" });
    await expect(steps).toHaveCSS("grid-auto-flow", "column");
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(steps).toHaveCSS("grid-auto-flow", "row");
  } finally {
    await Promise.all([...sessions.values()].filter(staffPage => staffPage !== operationsPage).map(staffPage => staffPage.close()));
  }
});
