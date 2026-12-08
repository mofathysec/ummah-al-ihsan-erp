import { expect, test, type Page } from "@playwright/test";

const passwords: Record<string, string> = JSON.parse(process.env.IHSAN_TEST_PASSWORDS ?? "{}");
const currency = new Intl.NumberFormat("ar-EG", { style: "currency", currency: "EGP", minimumFractionDigits: 2 });
const money = (value: number) => currency.format(value);

async function signIn(page: Page, name: string) {
  const logout = page.getByRole("button", { name: "خروج", exact: true });
  if (await logout.isVisible()) await logout.click();
  await page.getByRole("heading", { name: "تسجيل الدخول" }).waitFor();
  await page.getByLabel("اسم المستخدم").fill(name + ".dev");
  await page.getByLabel("كلمة المرور").fill(passwords[name + ".dev"]);
  await page.getByRole("button", { name: "دخول", exact: true }).click();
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

test("staff journey from Arabic receipt to two payments, evidence, and report drill-down", async ({ page }) => {
  await page.goto("/");
  await signIn(page, "fundraiser");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await page.getByRole("main").getByRole("link", { name: "تسجيل تحصيل", exact: true }).click();
  await page.getByLabel("المبلغ بالجنيه").fill("١٠٠٠٠");
  await page.getByLabel("الخزينة", { exact: true }).selectOption({ label: "الصندوق الرئيسي" });
  await page.getByLabel("مرجع التحصيل").fill("BROWSER-COLLECTION");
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
  await page.getByLabel("إضافة مستند").setInputFiles({ name: "support.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7\nBrowser fixture") });
  await page.getByRole("button", { name: "إرفاق", exact: true }).click();
  await expect(page.getByRole("link", { name: "support.pdf" })).toBeVisible();
  await openDialog(page, "إرسال إلى المالية");
  await confirm(page);
  await expect(page.getByRole("main").getByText("المالية · تأكيد التحصيل", { exact: true })).toBeVisible();

  await signIn(page, "accountant");
  await expect(page.getByRole("heading", { name: "تحصيلات تنتظر التأكيد" })).toBeVisible();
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
  await page.getByLabel("مبلغ البند 1").fill("5500");
  await page.getByRole("button", { name: "حفظ طلب الصرف" }).click();
  await expect(page.getByRole("heading", { name: /طلب صرف E-/ })).toBeVisible();
  const expense = new URL(page.url()).pathname;
  await openDialog(page, "إرسال للاعتماد");
  await confirm(page);
  await expect(page.getByText("المصروفات المدرسية", { exact: true })).toBeVisible();

  await signIn(page, "projectlead");
  await page.getByRole("main").getByRole("link", { name: "E-1", exact: true }).click();
  await openDialog(page, "اعتماد الطلب");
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
  await expect(page.getByRole("main").getByRole("link", { name: "R-1" })).toHaveAttribute("href", receipt);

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
  }
  await pay("2000", "BROWSER-PAY-1");
  await expect(page.getByRole("main").getByText(money(3500), { exact: true }).first()).toBeVisible();
  await pay("3500", "BROWSER-PAY-2");
  await expect(page.getByRole("main").getByText(money(5500), { exact: true }).first()).toBeVisible();

  await page.getByRole("main").getByRole("link", { name: "R-1", exact: true }).click();
  await expect(page.getByRole("link", { name: "المصروفات المدرسية" })).toHaveAttribute("href", expense);
  await expect(page.getByRole("main").getByText(/BROWSER-PAY-1/)).toBeVisible();
  await expect(page.getByRole("link", { name: "support.pdf" })).toBeVisible();
  await page.getByRole("navigation", { name: "مساحة العمل" }).getByRole("link", { name: "الأرصدة والتقارير" }).click();
  const education = page.getByRole("row").filter({ hasText: "صندوق التعليم" });
  await expect(education).toContainText(money(1500));
  await expect(education).toContainText(money(5500));
  await education.getByRole("link", { name: "صندوق التعليم" }).click();
  await expect(page.getByRole("heading", { name: "القيود المحاسبية" })).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: "J-1", exact: true })).toBeVisible();
  await page.getByRole("main").getByRole("link", { name: "J-1", exact: true }).click();
  await expect(page.getByRole("main").getByRole("link", { name: "R-1", exact: true })).toHaveAttribute("href", receipt);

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
  await expect(page).toHaveURL(new URL(leave, process.env.APP_ORIGIN).href);
  await openDialog(page, "اعتماد الإجازة");
  await confirm(page);
  await expect(page.getByRole("main").getByText("معتمد", { exact: true }).first()).toBeVisible();
});
