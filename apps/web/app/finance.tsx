"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { isFinance, readsFinance, useApi, useData, type Balances, type Event, type Fund, type JournalLink, type Named, type PageData, type Tracked, type Treasury } from "./api";
import { ActionDialog, Attachments, DataTable, Facts, Field, ListControls, PageTitle, Pagination, RecordLink, Result, ResultCount, Section, Timeline, day, egp, integer, labels, ltr, numeric, time, today, useListLocation } from "./components";

type Report = {
  asOf: string;
  totals: Balances & { cash: string; donationIncome: string; ledgerExpense: string };
  funds?: (Fund & Balances)[];
  fundPage?: PageData<Fund & Balances>;
  filteredTotals?: Balances;
  treasuries?: (Treasury & { balance: string })[];
};
type JournalLine = { id: string; debit: string; credit: string; account: { name: string; code: string }; treasury?: Named };
type Journal = JournalLink & {
  kind: string; movementAmount?: string; reason?: string; lines: JournalLine[]; period: { label: string }; actor: Named;
  receipt?: { id: string; number: number; reference: string }; payment?: { id: string; expenseId: string; number: number; reference: string };
  transfer?: { id: string; from: Named; to: Named; reference: string; amount: string };
  reverses?: JournalLink; reversal?: JournalLink; events?: Event[]; attachments?: Tracked["attachments"];
};

export function FinanceReport({ compact = false }: { compact?: boolean }) {
  const { session } = useApi();
  const location = useListLocation();
  const search = location.params.get("search") ?? "";
  const drilldown = readsFinance(session!.user.role);
  const report = useData<Report>("/reports/finance" + (drilldown ? "?" + new URLSearchParams({ page: String(location.page), search }) : ""));
  return <>
    {!compact && <PageTitle title="الأرصدة والتقارير" description="الأرصدة محسوبة من التحصيلات والقيود والحجوزات الفعلية."
      action={drilldown && <a href={"/api/v1/reports/finance.csv?" + new URLSearchParams({ search })} className="secondary">تنزيل أرصدة الصناديق</a>}/>}
    <Result result={report}>{data => <>
      <Section title="ملخص الأرصدة"><p className="subtle">كل الصناديق والخزائن · الحركات المثبتة حتى {day(data.asOf)}</p><Facts values={[
        ["إيراد التبرعات", egp(data.totals.donationIncome)], ["الرصيد الدفتري للخزائن", egp(data.totals.cash)],
        ["صافي المدفوع", egp(data.totals.paid)], ["المتبقي في الصناديق", egp(data.totals.remaining)],
        ["محجوز", egp(data.totals.reserved)], ["متاح للصرف", egp(data.totals.available)],
      ]}/><p className="subtle">المتبقي = التحصيل المؤكد − صافي المدفوع. المتاح للصرف = المتبقي − الحجز غير المستخدم.</p></Section>
      {data.funds && !compact && <Section title="أرصدة الصناديق">
        <ListControls key={search} search={search} setSearch={value => location.update({ search: value })} placeholder="اسم الصندوق"
          onClear={search ? location.clear : undefined}/>
        {data.fundPage && <ResultCount count={data.fundPage.count} visible={data.funds.length}/>}
        {search && data.filteredTotals && <Facts values={[
          ["محصّل في كل النتائج", egp(data.filteredTotals.received)], ["متاح للصرف في كل النتائج", egp(data.filteredTotals.available)],
        ]}/>}
        <DataTable headers={["الصندوق", "المحصّل", "محجوز", "مدفوع", "متاح للصرف", "المتبقي"]} rows={data.funds.map(row => [
        <RecordLink href={`/journals?fundId=${row.id}`}>{row.name}</RecordLink>,
        <Link aria-label={`قيود التحصيل · ${row.name} · ${egp(row.received)}`} href={`/journals?fundId=${row.id}&movement=receipts`}>{egp(row.received)}</Link>,
        <Link aria-label={`حجوزات ${row.name} · ${egp(row.reserved)}`} href={`/reports/funds/${row.id}`}>{egp(row.reserved)}</Link>,
        <Link aria-label={`قيود الدفع · ${row.name} · ${egp(row.paid)}`} href={`/journals?fundId=${row.id}&movement=payments`}>{egp(row.paid)}</Link>,
        <Link aria-label={`متاح للصرف · ${row.name} · ${egp(row.available)}`} href={`/reports/funds/${row.id}`}>{egp(row.available)}</Link>,
        <Link aria-label={`حركات ${row.name} · ${egp(row.remaining)}`} href={`/journals?fundId=${row.id}`}>{egp(row.remaining)}</Link>,
      ])}/>{data.fundPage && <Pagination data={data.fundPage} onPage={location.onPage}/>}</Section>}
      {data.treasuries && <Section title="أرصدة الخزائن والحسابات البنكية"><DataTable headers={["الخزينة", "النوع", "الرصيد"]} rows={data.treasuries.map(row => [
        <RecordLink href={`/journals?treasuryId=${row.id}`}>{row.name}</RecordLink>, labels[row.kind], <Link href={`/journals?treasuryId=${row.id}`}>{egp(row.balance)}</Link>,
      ])}/></Section>}
    </>}</Result>
  </>;
}

export function JournalList() {
  const location = useListLocation();
  const fund = location.params.get("fundId");
  const treasury = location.params.get("treasuryId");
  const movement = location.params.get("movement");
  const search = location.params.get("search") ?? "";
  const query = new URLSearchParams({ page: String(location.page), search: numeric(search).replace(/^J-/i, ""),
    ...(fund ? { fundId: fund } : {}), ...(treasury ? { treasuryId: treasury } : {}), ...(movement ? { movement } : {}) });
  const rows = useData<PageData<Journal>>("/journals?" + query);
  return <><PageTitle title="القيود المحاسبية" description={movement === "receipts" ? "حركات التحصيل والقيود العكسية المرتبطة." : movement === "payments" ? "حركات الدفع والقيود العكسية المرتبطة." : fund || treasury ? "القيود المرتبطة بالرصيد المحدد." : "دفتر اليومية ومراجع المستندات."}
    action={(fund || treasury) && <Link href="/journals" className="secondary">عرض كل القيود</Link>}/>
    <Section title="دفتر اليومية"><ListControls search={search} key={search} setSearch={value => location.update({ search: value })} placeholder="رقم القيد" onClear={search || fund || treasury ? location.clear : undefined}/>
      <Result result={rows}>{data => <><DataTable headers={["القيد", "النوع", "التاريخ", fund || treasury || movement ? "مبلغ الحركة" : "إجمالي القيد", "العكس"]} rows={data.items.map(row => [
        <RecordLink href={location.record(row.id)}>{ltr(`J-${row.number}`)}</RecordLink>, labels[row.kind], day(row.date), egp(row.movementAmount),
        row.reversal ? <RecordLink href={`/journals/${row.reversal.id}`}>القيد العكسي</RecordLink> : "—",
      ])}/><Pagination data={data} onPage={location.onPage}/></>}</Result></Section></>;
}

export function JournalDetail({ id }: { id: string }) {
  const router = useRouter();
  const { session, request } = useApi();
  const result = useData<Journal>("/journals/" + id);
  return <Result result={result}>{row => <>
    <PageTitle title={`القيد J-${row.number}`} description={labels[row.kind]} action={session?.user.role === "FINANCE_LEAD" && row.kind !== "REVERSAL" && !row.reversal &&
      <ActionDialog title="عكس القيد" destructive onSubmit={async form => {
        const reversal = await request<{ id: string }>(`/journals/${id}/reverse`, { method: "POST", financial: true, body: Object.fromEntries(form) });
        router.push("/journals/" + reversal.id);
      }}>{error => <>
        <p>يُثبت قيد مقابل يعكس المدين والدائن لكل حساب أدناه. يبقى القيد الأصلي متاحاً للمراجعة.</p>
        <DataTable headers={["الحساب أو الخزينة", "المدين بعد العكس", "الدائن بعد العكس"]} rows={row.lines.map(line => [
          line.treasury?.name ?? line.account.name, egp(line.credit), egp(line.debit),
        ])}/>
        <Field label="تاريخ العكس" name="date" error={error}><input type="date" name="date" defaultValue={today()} required/></Field>
        <Field label="سبب العكس" name="reason" error={error}><textarea name="reason" required maxLength={1500}/></Field>
      </>}</ActionDialog>}/>
    <Section title="بيانات القيد"><Facts values={[
      ["التاريخ المحاسبي", day(row.date)], ["الفترة", row.period.label], ["أثبته", row.actor.name], ["سبب العكس", row.reason],
      ["المستند", row.receipt ? <RecordLink href={`/receipts/${row.receipt.id}`}>{ltr(`R-${row.receipt.number}`)}</RecordLink>
        : row.payment ? <RecordLink href={`/expenses/${row.payment.expenseId}#payment-${row.payment.id}`}>{ltr(`P-${row.payment.number}`)}</RecordLink> : row.transfer?.reference && ltr(row.transfer.reference)],
      ["من الخزينة", row.transfer?.from.name], ["إلى الخزينة", row.transfer?.to.name],
      ["القيد الأصلي", row.reverses && <RecordLink href={`/journals/${row.reverses.id}`}>{ltr(`J-${row.reverses.number}`)}</RecordLink>],
      ["القيد العكسي", row.reversal && <RecordLink href={`/journals/${row.reversal.id}`}>{ltr(`J-${row.reversal.number}`)}</RecordLink>],
    ]}/></Section>
    <Section title="بنود القيد"><DataTable headers={["الحساب", "الخزينة", "مدين", "دائن"]} rows={row.lines.map(line => [
      <>{ltr(line.account.code)} · {line.account.name}</>, line.treasury?.name ?? "—", egp(line.debit), egp(line.credit),
    ])}/></Section>
    {row.transfer && <><Attachments record={{ id: row.transfer.id, attachments: row.attachments ?? [], events: row.events ?? [] }} path="transfers" canUpload={isFinance(session!.user.role)}/>
      <Timeline events={row.events ?? []}/></>}
  </>}</Result>;
}

export function TransferForm() {
  const router = useRouter();
  const { request } = useApi();
  const treasuries = useData<Treasury[]>("/treasuries");
  return <><PageTitle title="تحويل بين الخزائن" description="انقل الرصيد بين خزينة وحساب بنكي أو بين حسابين."/>
    <Section title="ترحيل تحويل داخلي"><Result result={treasuries}>{data => <ActionDialog title="تسجيل تحويل داخلي" onSubmit={async form => {
      const body = { ...Object.fromEntries(form), amount: numeric(String(form.get("amount"))) };
      const row = await request<{ journalId: string }>("/transfers", { method: "POST", body, financial: true });
      router.push("/journals/" + row.journalId);
    }}>{error => <>
      <p>عند التأكيد يُخصم المبلغ من الخزينة المصدر ويضاف إلى الخزينة الوجهة. لا تتغير إيرادات التبرعات.</p>
      {(["fromId", "toId"] as const).map((key, index) => <Field key={key} label={index === 0 ? "الخزينة المصدر" : "الخزينة الوجهة"} name={key} error={error}>
        <select name={key} defaultValue="" required><option value="">اختر الخزينة</option>{data.filter(row => row.active).map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select>
      </Field>)}
      <Field label="المبلغ" name="amount" error={error}><input name="amount" inputMode="decimal" dir="ltr" required/></Field>
      <Field label="التاريخ المحاسبي" name="date" error={error}><input name="date" type="date" defaultValue={today()} required/></Field>
      <Field label="المرجع" name="reference" error={error}><input name="reference" dir="auto" required maxLength={160}/></Field>
    </>}</ActionDialog>}</Result></Section>
  </>;
}

type Reconciliation = {
  page: number; movementPage: number; pageSize: number; statementCount: number;
  treasury: Treasury; statementTotal: string; ledgerTotal: string; difference: string; unmatchedStatementTotal: string; unmatchedLedgerTotal: string; openStatementCount: number; openMovementCount: number;
  statements: { id: string; reference: string; amount: string; date: string; line?: { journalId: string } }[];
  movements: { id: string; amount: string; journal: JournalLink & { kind: string } }[];
};

export function Reconcile() {
  const { session, request, refresh } = useApi();
  const treasuries = useData<Treasury[]>("/treasuries");
  const [bank, setBank] = useState("");
  const [page, setPage] = useState(1);
  const [movementPage, setMovementPage] = useState(1);
  const selected = bank || treasuries?.data?.find(row => row.kind === "BANK")?.id;
  const result = useData<Reconciliation>(selected ? `/reconciliation/${selected}?page=${page}&movementPage=${movementPage}` : null);
  const finance = isFinance(session!.user.role);
  const save = async (path: string, body: unknown) => {
    await request(path, { method: "POST", body, financial: true });
    refresh();
  };
  return <><PageTitle title="التسوية البنكية" description="أدخل حركة كشف الحساب وطابقها مع حركة دفترية بالقيمة الموقعة نفسها."/>
    <Section title="الحساب البنكي"><Result result={treasuries}>{data => <div className="toolbar">
      <Field label="الحساب البنكي"><select value={selected ?? ""} onChange={event => { setBank(event.target.value); setPage(1); setMovementPage(1); }}>
        {data.filter(row => row.kind === "BANK").length === 0 && <option value="">لا توجد حسابات بنكية</option>}
        {data.filter(row => row.kind === "BANK").map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></Field>
      {finance && selected && <ActionDialog title="إدخال حركة كشف" onSubmit={form => save("/statements", {
        treasuryId: selected, amount: numeric(String(form.get("amount"))), date: form.get("date"), reference: form.get("reference"),
      })}>{error => <>
        <Field label="المبلغ الموقّع" name="amount" error={error} hint="الإيداع موجب والسحب سالب"><input name="amount" inputMode="decimal" dir="ltr" required/></Field>
        <Field label="تاريخ الكشف" name="date" error={error}><input name="date" type="date" defaultValue={today()} required/></Field>
        <Field label="مرجع الكشف" name="reference" error={error}><input name="reference" dir="auto" required maxLength={160}/></Field>
      </>}</ActionDialog>}
    </div>}</Result></Section>
    {selected && <Result result={result}>{data => <>
      <Section title="مجاميع التسوية"><Facts values={[
        ["إجمالي جانب الكشف", egp(data.statementTotal)], ["إجمالي جانب الدفتر", egp(data.ledgerTotal)], ["فرق المجاميع", egp(data.difference)],
        ["أسطر كشف غير مطابقة", integer(data.openStatementCount)], ["صافي الكشف غير المطابق", egp(data.unmatchedStatementTotal)],
        ["حركات دفترية غير مطابقة", integer(data.openMovementCount)], ["صافي الدفتر غير المطابق", egp(data.unmatchedLedgerTotal)],
      ]}/><p className="subtle">فرق المجاميع يساوي صافي الكشف غير المطابق مطروحاً منه صافي الدفتر غير المطابق. افتح السطر أو القيد لمراجعة مصدر الحركة.</p></Section>
      <Section title="أسطر كشف الحساب"><DataTable headers={["المرجع", "التاريخ", "المبلغ", "المطابقة"]} rows={data.statements.map(row => [
        <RecordLink href={`/reconciliation/statement/${row.id}`}>{ltr(row.reference)}</RecordLink>, day(row.date), egp(row.amount),
        row.line ? <div className="actions"><RecordLink href={`/journals/${row.line.journalId}`}>القيد المطابق</RecordLink>
          {finance && <ActionDialog title="إلغاء المطابقة" onSubmit={form => save(`/statements/${row.id}/unmatch`, { reason: form.get("reason") })}>{error =>
            <Field label="سبب إلغاء المطابقة" name="reason" error={error}><textarea name="reason" maxLength={1500} required/></Field>}</ActionDialog>}</div>
          : finance ? <RecordLink href={`/reconciliation/statement/${row.id}`}>مطابقة حركة</RecordLink> : "غير مطابق",
      ])}/><Pagination data={{ items: data.statements, page: data.page, pageSize: data.pageSize, count: data.statementCount }} onPage={setPage}/></Section>
      <Section title="الحركات الدفترية غير المطابقة"><DataTable headers={["القيد", "التاريخ", "المبلغ"]} rows={data.movements.map(row => [
        <RecordLink href={`/journals/${row.journal.id}`}>{ltr(`J-${row.journal.number}`)}</RecordLink>, day(row.journal.date), egp(row.amount),
      ])}/><Pagination data={{ items: data.movements, page: data.movementPage, pageSize: data.pageSize, count: data.openMovementCount }} onPage={setMovementPage}/></Section>
    </>}</Result>}
  </>;
}

type Period = { id: string; label: string; start: string; end: string; closedAt?: string };
export function Periods() {
  const { session, request, refresh } = useApi();
  const periods = useData<Period[]>("/periods");
  const lead = session?.user.role === "FINANCE_LEAD";
  return <><PageTitle title="الفترات المالية" action={lead && <ActionDialog title="فتح فترة مالية" onSubmit={async form => {
    await request("/periods", { method: "POST", body: Object.fromEntries(form) }); refresh();
  }}>{error => <>
    <Field label="اسم الفترة" name="label" error={error}><input name="label" required maxLength={160}/></Field>
    <Field label="من تاريخ" name="start" error={error}><input type="date" name="start" required/></Field>
    <Field label="إلى تاريخ" name="end" error={error}><input type="date" name="end" required/></Field>
  </>}</ActionDialog>}/>
    <Section title="الفترات"><Result result={periods}>{data => <DataTable headers={["الفترة", "البداية", "النهاية", "الحالة", "الإجراء"]} rows={data.map(row => [
      row.label, day(row.start), day(row.end), row.closedAt ? `مغلقة · ${time(row.closedAt)}` : "مفتوحة",
      !row.closedAt && lead && <ActionDialog title="إغلاق الفترة" destructive onSubmit={async form => {
        await request(`/periods/${row.id}/close`, { method: "POST", body: Object.fromEntries(form), financial: true }); refresh();
      }}>{error => <><p>لن يقبل النظام قيوداً بتواريخ بين {day(row.start)} و{day(row.end)} بعد إغلاق {row.label}.</p>
        <Field label="سبب الإغلاق" name="reason" error={error}><textarea name="reason" required maxLength={1500}/></Field></>}</ActionDialog>,
    ])}/>}</Result></Section></>;
}

export function Chart() {
  const accounts = useData<{ id: string; code: string; name: string; kind: string }[]>("/accounts");
  return <><PageTitle title="دليل الحسابات"/><Section title="الحسابات"><Result result={accounts}>{data => <DataTable headers={["الرمز", "الحساب", "النوع"]} rows={data.map(row => [
    ltr(row.code), row.name, labels[row.kind],
  ])}/>}</Result></Section></>;
}

export function FinanceSettings({ tab }: { tab: "treasuries" | "funds" }) {
  const { session, request, refresh } = useApi();
  const rows = useData<(Fund & Treasury)[]>("/" + tab);
  const projects = useData<Named[]>(tab === "funds" ? "/projects" : null);
  const lead = session?.user.role === "FINANCE_LEAD";
  const edit = (row?: Fund & Treasury) => <ActionDialog title={row ? "تعديل البيانات" : tab === "funds" ? "إضافة صندوق تمويل" : "إضافة خزينة"} onSubmit={async form => {
    const fields = { name: form.get("name"), active: form.get("active") === "yes" };
    const body = row ? fields : tab === "funds" ? { ...fields, restriction: form.get("restriction") || null, projectIds: form.getAll("projectIds") }
      : { ...fields, kind: form.get("kind") };
    await request("/" + tab + (row ? "/" + row.id : ""), { method: row ? "PATCH" : "POST", body }); refresh();
  }}>{error => <>
    <Field label="الاسم" name="name" error={error}><input name="name" defaultValue={row?.name} maxLength={160} required/></Field>
    <Field label="الحالة"><select name="active" defaultValue={row?.active === false ? "no" : "yes"}><option value="yes">نشط</option><option value="no">غير نشط</option></select></Field>
    {!row && (tab === "funds" ? <>
      <Field label="قيد الاستخدام" name="restriction" error={error}><textarea name="restriction" maxLength={1500}/></Field>
      <Field label="المشاريع المؤهلة" name="projectIds" error={error}><select name="projectIds" multiple>
        {projects?.data?.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}</select></Field>
    </> : <Field label="نوع الخزينة"><select name="kind"><option value="CASH">صندوق نقدي</option><option value="BANK">حساب بنكي</option></select></Field>)}
  </>}</ActionDialog>;
  const title = tab === "funds" ? "الصناديق والقيود" : "الخزائن والحسابات البنكية";
  return <><PageTitle title={title} action={lead && edit()}/><Section title={title}><Result result={rows}>{data => <DataTable headers={["الاسم", "النوع أو القيود", "الحالة", "الإجراء"]}
    rows={data.map(row => [row.name, tab === "funds" ? row.restriction ?? "تمويل غير مقيّد" : labels[row.kind], row.active ? "نشط" : "غير نشط", lead && edit(row)])}/>}</Result></Section></>;
}

type FinancialEvent = Event & { kind: string; recordId: string };
export function AuditTrail() {
  const [page, setPage] = useState(1);
  const events = useData<PageData<FinancialEvent>>("/audit/finance?page=" + page);
  const target: Record<string, string> = { RECEIPT: "receipts", EXPENSE: "expenses" };
  return <><PageTitle title="السجل المالي للمراجعة"/><Section title="الأحداث المالية"><Result result={events}>{data => <>
    <DataTable headers={["الحدث", "الوقت", "المستخدم", "السجل", "السبب"]} rows={data.items.map(row => [
      labels[row.action] ?? row.action, time(row.createdAt), row.actor.name,
      target[row.kind] ? <RecordLink href={`/${target[row.kind]}/${row.recordId}`}>{labels[row.kind]}</RecordLink> : labels[row.kind] ?? row.kind,
      row.reason ?? "—",
    ])}/><Pagination data={data} onPage={setPage}/></>}</Result></Section></>;
}

type BankStatement = Tracked & { reference: string; amount: string; date: string; treasury: Treasury; line?: { journal: JournalLink } };
export function StatementDetail({ id }: { id: string }) {
  const { session, request, refresh } = useApi();
  const [page, setPage] = useState(1);
  const result = useData<BankStatement>("/statements/" + id);
  const candidates = useData<PageData<Reconciliation["movements"][number]>>(result?.data?.line ? null : `/statements/${id}/candidates?page=${page}`);
  const finance = isFinance(session!.user.role);
  return <Result result={result}>{row => <>
    <PageTitle title="حركة كشف بنكي" description={row.treasury.name} action={<Link className="secondary" href="/reconciliation">العودة إلى التسوية</Link>}/>
    <Section title="بيانات حركة الكشف"><Facts values={[
      ["المرجع", ltr(row.reference)], ["التاريخ", day(row.date)], ["المبلغ", egp(row.amount)],
      ["الحالة", row.line ? "مطابقة" : "غير مطابقة"],
      ["الخطوة التالية", row.line ? "—" : "المالية · مطابقة الحركة"],
      ["القيد المطابق", row.line && <RecordLink href={`/journals/${row.line.journal.id}`}>{ltr(`J-${row.line.journal.number}`)}</RecordLink>],
    ]}/></Section>
    {!row.line && <Section title="الحركات المطابقة للمبلغ"><Result result={candidates}>{data => <>
      <DataTable headers={["القيد", "التاريخ", "المبلغ", "الإجراء"]} rows={data.items.map(line => [
        <RecordLink href={`/journals/${line.journal.id}`}>{ltr(`J-${line.journal.number}`)}</RecordLink>, day(line.journal.date), egp(line.amount),
        finance && <ActionDialog title="مطابقة الحركة" onSubmit={async () => {
          await request(`/statements/${id}/match`, { method: "POST", body: { lineId: line.id }, financial: true }); refresh();
        }}>{() => <p>تطابق حركة كشف {row.treasury.name} بقيمة {egp(row.amount)} مع القيد {ltr(`J-${line.journal.number}`)}.</p>}</ActionDialog>,
      ])} empty="لا توجد حركة دفترية غير مطابقة بالمبلغ نفسه في هذا الحساب."/>
      <Pagination data={data} onPage={setPage}/>
    </>}</Result></Section>}
    <Timeline events={row.events}/>
  </>}</Result>;
}

type FundReservation = { id: string; createdAt: string; expense: { id: string; number: number; purpose: string }; amount: string;
  released: string; paid: string; reserved: string; specificallyAssigned: boolean };

export function FundReport({ id }: { id: string }) {
  const [page, setPage] = useState(1);
  const result = useData<Balances & PageData<FundReservation> & { fund: Fund }>(`/reports/funds/${id}?page=${page}`);
  return <Result result={result}>{report => <>
    <PageTitle title={report.fund.name} description="حركات الصندوق وأثر الحجوزات على الرصيد المتاح"
      action={<Link className="secondary" href="/reports">العودة إلى الأرصدة والتقارير</Link>}/>
    <Section title="أرصدة الصندوق" action={<RecordLink href={`/journals?fundId=${id}`}>القيود المحاسبية</RecordLink>}>
      <Facts values={[["المحصّل", egp(report.received)], ["محجوز", egp(report.reserved)], ["مدفوع", egp(report.paid)],
        ["متاح للصرف", egp(report.available)], ["المتبقي", egp(report.remaining)]]}/>
    </Section>
    <Section title="حركات الحجز">
      <DataTable headers={["طلب الصرف", "تاريخ الحجز", "المصدر", "الأصل", "المحرر", "محجوز", "مدفوع"]} rows={report.items.map(row => [
        <RecordLink href={`/expenses/${row.expense.id}#expense-funding`}>{ltr(`E-${row.expense.number}`)} · {row.expense.purpose}</RecordLink>,
        day(row.createdAt), row.specificallyAssigned ? "تخصيص مباشر" : "تمويل مجمّع", egp(row.amount), egp(row.released),
        egp(row.reserved), egp(row.paid),
      ])}/>
      <Pagination data={report} onPage={setPage}/>
    </Section>
  </>}</Result>;
}
