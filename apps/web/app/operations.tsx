"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { isFinance, readsFinance, useApi, useData, type Balances, type Fund, type JournalLink, type Named, type PageData, type Tracked, type Treasury } from "./api";
import { ActionDialog, Alert, Attachments, Badge, DataTable, DocumentSummary, Facts, Field, FieldError, ListBack, ListControls, PageTitle, Pagination, RecordLink, Result, ResultCount, Section, Timeline, day, egp, labels, ltr, numeric, piastres, today, useAction, useDocumentAnchor, useListLocation } from "./components";

type Project = Named & { purpose: string; department: Named };
export type Payment = Tracked & { createdAt: string; uses: { reservationId: string; amount: string }[]; number: number; status: string; amount: string; reference?: string; date?: string; treasury: Treasury; journal?: JournalLink & { reversal?: JournalLink } };
export type Expense = Tracked & {
  number: number; project: Project; projectId: string; creator: Named; purpose: string; payee: string; amount: string; status: string;
  nextRole?: string; paid: string; reserved: string; outstanding: string; fundingStatus: string; paymentStatus: string;
  lines: { id: string; description: string; amount: string }[];
  reserves: { id: string; fund: Fund; amount: string; unused: string; paid: string; released: string; specificallyAssigned: boolean; allocationId?: string; receipt?: JournalLink }[];
  payments: Payment[]; canApprove: boolean; approvers: Named[]; eligibleFunding?: (Named & { available: string })[];
};

export function ExpenseList({ pending = false }: { pending?: boolean }) {
  const { session } = useApi();
  const location = useListLocation();
  const search = location.params.get("search") ?? "";
  const status = location.params.get("status") ?? "";
  const filter = new URLSearchParams({ page: String(location.page), search: numeric(search), status, ...(pending ? { pending: "1" } : {}) });
  const rows = useData<PageData<Expense>>("/expenses?" + filter);
  return <>
    <PageTitle title={pending ? "طلبات تنتظر اعتمادي" : "طلبات الصرف"}
      description={pending ? "الطلبات المقدمة ضمن نطاق اعتمادك وحد المبلغ." : "تابع الاعتماد والحجز والدفع لكل طلب."}
      action={session?.user.role === "OPERATIONS" && <Link className="primary" href="/expenses/new">طلب صرف جديد</Link>}/>
    <Section title="سجل الطلبات"><ListControls search={search} key={search} setSearch={value => location.update({ search: value })} status={status}
      setStatus={pending ? undefined : value => location.update({ status: value })} onClear={search || status ? location.clear : undefined}
      statuses={["DRAFT", "SUBMITTED", "RETURNED", "APPROVED", "REJECTED", "CANCELLED"]}/>
      <Result result={rows}>{data => <><ResultCount count={data.count} visible={data.items.length}/><DataTable headers={["الطلب", "المشروع", "المبلغ", "الاعتماد", "المحجوز", "المدفوع", "الخطوة التالية"]} rows={data.items.map(row => [
        <RecordLink href={location.record(row.id)}>{row.purpose}</RecordLink>, row.project.name, egp(row.amount), <Badge value={row.status}/>,
        egp(row.reserved), egp(row.paid), row.nextRole ? labels[row.nextRole] : "—",
      ])} empty={pending ? "لا توجد طلبات ضمن قائمة اعتمادك." : "لا توجد طلبات صرف مطابقة."}/><Pagination data={data} onPage={location.onPage}/></>}</Result>
    </Section>
  </>;
}

export function ExpenseForm({ id }: { id?: string }) {
  const initial = useData<Expense>(id ? "/expenses/" + id : null);
  return id ? <Result result={initial}>{row => <ExpenseEditor initial={row}/>}</Result> : <ExpenseEditor/>;
}

function ExpenseEditor({ initial }: { initial?: Expense }) {
  const router = useRouter();
  const { request } = useApi();
  const projects = useData<Project[]>("/projects");
  const action = useAction();
  const [lines, setLines] = useState(() => initial?.lines.map((_, index) => index) ?? [0]);
  const [sequence, setSequence] = useState(lines.length);
  return <>
    <PageTitle title={initial ? "تعديل طلب الصرف" : "طلب صرف جديد"} description="حدد المشروع والغرض والمستفيد وأضف بنود المصروف."/>
    <Section title="بيانات طلب الصرف"><Alert error={action.error ?? projects?.error}/>
      <form className="stack" onSubmit={event => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const body = {
          projectId: form.get("projectId"), purpose: form.get("purpose"), payee: form.get("payee"),
          lines: lines.map(index => ({ description: form.get("description-" + index), amount: numeric(String(form.get("amount-" + index))) })),
        };
        void action.run(async () => {
          const saved = await request<{ id: string }>(initial ? "/expenses/" + initial.id : "/expenses", { method: initial ? "PATCH" : "POST", body });
          router.push("/expenses/" + saved.id);
        });
      }}>
        <div className="form-grid">
          <Field label="المشروع" name="projectId" error={action.error}><select name="projectId" required defaultValue={initial?.projectId ?? ""}>
            <option value="">اختر المشروع</option>{projects?.data?.filter(row => row.active).map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></Field>
          <Field label="المستفيد من الدفع" name="payee" error={action.error}><input name="payee" required maxLength={160} defaultValue={initial?.payee}/></Field>
        </div>
        <Field label="غرض الصرف" name="purpose" error={action.error}><textarea name="purpose" maxLength={1500} required defaultValue={initial?.purpose}/></Field>
        <fieldset><legend>بنود المصروف</legend><FieldError error={action.error} name="lines"/>
          {lines.map((index, position) => <div className="form-row" key={index}>
            <Field label={`وصف البند ${position + 1}`}><input name={"description-" + index} required maxLength={160} defaultValue={initial?.lines[index]?.description}/></Field>
            <Field label={`مبلغ البند ${position + 1}`}><input name={"amount-" + index} inputMode="decimal" dir="ltr" required defaultValue={initial?.lines[index]?.amount}/></Field>
            {lines.length > 1 && <button className="secondary" type="button" onClick={() => setLines(values => values.filter(value => value !== index))}>إزالة</button>}
          </div>)}
          <button type="button" className="secondary" disabled={lines.length >= 50} onClick={() => { setLines(values => [...values, sequence]); setSequence(sequence + 1); }}>إضافة بند</button>
        </fieldset>
        <div className="actions"><button className="primary" type="submit" disabled={action.busy || !projects?.data}>حفظ طلب الصرف</button>
          <Link className="secondary" href={initial ? "/expenses/" + initial.id : "/expenses"}>رجوع</Link></div>
      </form>
    </Section>
  </>;
}

function FundingSource({ funds, index, position, projectId }: { funds: Fund[]; index: number; position: number; projectId: string }) {
  const [selected, setSelected] = useState("");
  const sources = useData<{ pooled: Balances; specific: ({ id: string; receipt: JournalLink } & Balances)[] }>(selected ? "/funds/" + selected + "/sources?projectId=" + projectId : null);
  return <div className="form-row">
    <Field label={`صندوق التمويل ${position}`}><select name={"fund-" + index} required value={selected} onChange={event => setSelected(event.target.value)}>
      <option value="">اختر الصندوق</option>{funds.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></Field>
    <Field label={`مصدر التمويل ${position}`}><select key={selected} name={"source-" + index} required defaultValue="">
      <option value="">{selected && !sources?.data ? "جارٍ جلب المصادر…" : "اختر المصدر"}</option>
      {sources?.data && <><option value="pooled">{`تمويل مجمّع · ${egp(sources.data.pooled.available)} متاح`}</option>
        {sources.data.specific.map(row => <option key={row.id} value={row.id}>{`تحصيل R-${row.receipt.number} · ${egp(row.available)} متاح`}</option>)}</>}
    </select></Field>
    <Field label={`المبلغ المحجوز ${position}`}><input name={"amount-" + index} required inputMode="decimal" dir="ltr"/></Field>
    <Alert error={sources?.error}/>
  </div>;
}

function ReserveDialog({ expense }: { expense: Expense }) {
  const { request, refresh } = useApi();
  const funds = useData<Fund[]>("/funds");
  const [splits, setSplits] = useState([0]);
  const [sequence, setSequence] = useState(1);
  return <ActionDialog title="حجز التمويل" onSubmit={async form => {
    const choices = splits.map(index => ({
      fundId: form.get("fund-" + index), amount: numeric(String(form.get("amount-" + index))),
      allocationId: form.get("source-" + index) === "pooled" ? undefined : form.get("source-" + index),
    }));
    await request(`/expenses/${expense.id}/reserve`, { method: "POST", body: { choices }, financial: true });
    setSplits([0]); refresh();
  }}>{error => <>
    <p>يرتبط الحجز بطلب {expense.purpose} ويخفض المتاح في المصادر المختارة.</p>
    <Alert error={funds?.error}/><FieldError name="choices" error={error}/>
    {splits.map((index, position) => <div key={index}>
      <FundingSource projectId={expense.projectId} index={index} position={position + 1} funds={funds?.data?.filter(fund => fund.active && (!fund.restriction || fund.projects.some(row => row.projectId === expense.projectId))) ?? []}/>
      {splits.length > 1 && <button className="secondary" type="button" onClick={() => setSplits(values => values.filter(value => value !== index))}>إزالة المصدر</button>}
    </div>)}
    <button className="secondary" type="button" disabled={splits.length >= 30} onClick={() => { setSplits(values => [...values, sequence]); setSequence(sequence + 1); }}>إضافة مصدر</button>
  </>}</ActionDialog>;
}

function PaymentIntentDialog({ expense }: { expense: Expense }) {
  const { request, refresh } = useApi();
  const treasuries = useData<Treasury[]>("/treasuries");
  return <ActionDialog title="بدء دفعة يدوية" onSubmit={async form => {
    const uses = expense.reserves.flatMap(reserve => {
      const value = form.get("use-" + reserve.id);
      return typeof value === "string" && value.trim() ? [{ reservationId: reserve.id, amount: numeric(value) }] : [];
    });
    await request(`/expenses/${expense.id}/payments`, { method: "POST", financial: true, body: {
      amount: numeric(String(form.get("amount"))), method: form.get("method"), treasuryId: form.get("treasuryId"), uses: uses.length ? uses : undefined,
    } });
    refresh();
  }}>{error => <>
    <Facts values={[["المستفيد", expense.payee], ["المحجوز القابل للدفع", egp(expense.reserved)], ["المتبقي من المعتمد", egp(expense.outstanding)]]}/>
    <p>سجّل عملية واحدة قيد المتابعة. بعد التحقق من الخصم سجّل مرجع التسوية لإثباتها في الدفاتر.</p>
    <Alert error={treasuries?.error}/><Field label="مبلغ الدفعة" name="amount" error={error}><input name="amount" dir="ltr" inputMode="decimal" required/></Field>
    <Field label="مصدر الدفع" name="treasuryId" error={error}><select name="treasuryId" required defaultValue=""><option value="">اختر الخزينة</option>
      {treasuries?.data?.filter(row => row.active).map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></Field>
    <Field label="طريقة الدفع" name="method" error={error}><select name="method">{["CASH", "BANK_TRANSFER", "CHEQUE"].map(value => <option key={value} value={value}>{labels[value]}</option>)}</select></Field>
    <details><summary>توزيع الدفعة على الحجوزات</summary><p className="subtle">يُستهلك أقدم حجز أولاً عند ترك التوزيع فارغاً.</p>
      {expense.reserves.filter(row => piastres(row.unused) > 0).map(row => <Field key={row.id} label={`${row.fund.name} · متاح ${egp(row.unused)}`}>
        <input name={"use-" + row.id} inputMode="decimal" dir="ltr"/></Field>)}
    </details>
  </>}</ActionDialog>;
}

function PaymentDetail({ payment, expense, finance }: { payment: Payment; expense: Expense; finance: boolean }) {
  const { request, refresh, session } = useApi();
  const open = ["PENDING", "UNCERTAIN"].includes(payment.status);
  const decide = (kind: "POST" | "VOID" | "UNCERTAIN") => async (form: FormData) => {
    const reason = form.get("reason") || undefined;
    const body = kind === "POST" ? { action: kind, reason, date: form.get("date"), reference: form.get("reference") } : { action: kind, reason };
    await request(`/payments/${payment.id}/decision`, { method: "POST", body, financial: true });
    refresh();
  };
  return <details className="payment" id={`payment-${payment.id}`} open={open}><summary>{ltr(`P-${payment.number}`)} <strong>{egp(payment.amount)}</strong> <Badge value={payment.status}/></summary>
    <Facts values={[["المصدر", payment.treasury.name], ["المستفيد", expense.payee], ["مرجع التسوية", payment.reference && ltr(payment.reference)],
      ["تاريخ الدفع", day(payment.date)], ["القيد", payment.journal && readsFinance(session!.user.role) &&
        <RecordLink href={`/journals/${payment.journal.id}`}>{ltr(`J-${payment.journal.number}`)}</RecordLink>]]}/>
    <Link className="secondary" href={`/expenses/${expense.id}/payments/${payment.id}/print`}>معاينة طباعة سند الصرف</Link>
    {finance && open && <div className="actions">
      <ActionDialog title="إثبات الدفع" onSubmit={decide("POST")}>{error => <>
        <p>سيُثبت خصم {egp(payment.amount)} من {payment.treasury.name} إلى {expense.payee} ويُستهلك ذلك الجزء من الحجز.</p>
        <Field label="تاريخ الدفع" name="date" error={error}><input type="date" name="date" defaultValue={today()} required/></Field>
        <Field label="مرجع الدفع" name="reference" error={error}><input name="reference" dir="auto" maxLength={160} required/></Field>
        <Field label="نتيجة التحقق" name="reason" error={error}><textarea name="reason" maxLength={1500} required={payment.status === "UNCERTAIN"}/></Field>
      </>}</ActionDialog>
      {payment.status === "PENDING" && <ActionDialog title="نتيجة الدفع غير مؤكدة" onSubmit={decide("UNCERTAIN")}>{error =>
        <Field label="سبب فتح التحقيق" name="reason" error={error}><textarea name="reason" required maxLength={1500}/></Field>}</ActionDialog>}
      <ActionDialog title="تأكيد عدم الخصم" destructive onSubmit={decide("VOID")}>{error => <>
        <p>تُغلق المتابعة وتتاح محاولة جديدة بعد توثيق عدم الخصم.</p>
        <Field label="دليل عدم الخصم" name="reason" error={error}><textarea name="reason" required maxLength={1500}/></Field>
      </>}</ActionDialog>
    </div>}
    <Attachments record={payment} path="payments" canUpload={finance}/>
    <Timeline events={payment.events}/>
  </details>;
}

export function ExpenseDetail({ id }: { id: string }) {
  const fromInbox = useSearchParams().get("fromInbox") === "1";
  const { session, request, refresh } = useApi();
  const result = useData<Expense>("/expenses/" + id);
  const caseLinks = useData<{ deliveries: number }>(session && readsFinance(session.user.role) ? "/case-financial-links/" + id : null);
  useDocumentAnchor(Boolean(result?.data));
  return <Result result={result}>{row => {
    const user = session!.user;
    const owner = row.creator.id === user.id;
    const draft = owner && ["DRAFT", "RETURNED"].includes(row.status);
    const finance = isFinance(user.role);
    const openPayment = row.payments.some(payment => ["PENDING", "UNCERTAIN"].includes(payment.status));
    const review = (action: string, needReason = false) => async (form: FormData) => {
      await request(`/expenses/${id}/review`, { method: "POST", body: { action, reason: needReason ? form.get("reason") : undefined } });
      refresh();
    };
    const reason = (error?: Error) => <Field label="السبب" name="reason" error={error}><textarea name="reason" maxLength={1500} required/></Field>;
    return <>
      <DocumentSummary title={`طلب صرف E-${row.number}`} purpose={row.purpose} amount={row.amount} status={row.status} next={row.nextRole}
        links={<><a href="#expense-lines">البنود</a><a href="#expense-funding">مصادر التمويل</a>
          {row.payments.length > 0 && <a href="#expense-payments">الدفعات والقيود</a>}
          <a href="#expense-evidence">المستندات</a><a href="#expense-history">سجل الاعتماد والأحداث</a></>}/>
      <div className="actions"><ListBack base={fromInbox ? "/expenses/inbox" : "/expenses"} label="العودة إلى طلبات الصرف"/></div>
      <Section title="تفاصيل طلب الصرف">
        <Facts values={[["المشروع", row.project.name], ["المستفيد", row.payee], ["مقدم الطلب", row.creator.name],
          ["محجوز", egp(row.reserved)], ["مدفوع", egp(row.paid)], ["متبقي الطلب", egp(row.outstanding)], ["المعتمدون المختصون", row.approvers.map(approver => approver.name).join("، ") || "—"]]}/>
        {!!caseLinks?.data?.deliveries && <p className="subtle">عمليات تقديم خدمات مرتبطة بطلب الصرف {caseLinks.data.deliveries}</p>}
        <p className="subtle funding-definition">المحجوز التزام لهذا الطلب لم يُصرف بعد. المدفوع هو صافي الدفعات المثبتة. المتاح للصرف يُحسب لكل صندوق بعد خصم المدفوع والحجز غير المستخدم.</p>
        <div className="actions">
          {draft && <><Link className="primary" href={`/expenses/${id}/edit`}>تعديل الطلب</Link>
            <ActionDialog title="إرسال للاعتماد" onSubmit={review("SUBMIT")}>{() => <p>يُرسل طلب {row.purpose} بقيمة {egp(row.amount)} للمراجعة.</p>}</ActionDialog></>}
          {row.canApprove && row.status === "SUBMITTED" && <>
            <ActionDialog title="اعتماد الطلب" onSubmit={review("APPROVE")}>{() => <>
              <Facts values={[["مقدم الطلب", row.creator.name], ["المشروع", row.project.name], ["الغرض", row.purpose],
                ["المستفيد", row.payee], ["قيمة الطلب", egp(row.amount)]]}/>
              <div>
                <h3>الأدلة الداعمة</h3>
                {row.attachments.length ? <ul className="files">{row.attachments.map(file =>
                  <li key={file.id}><a href={`/api/v1/attachments/${file.id}`}>{file.filename}</a></li>)}</ul> : <p>لم ترفق مستندات بهذا الطلب.</p>}
              </div>
              <DataTable headers={["الصندوق المؤهل", "متاح للصرف"]} rows={(row.eligibleFunding ?? []).map(fund => [fund.name, egp(fund.available)])}
                empty="لا توجد صناديق نشطة مؤهلة لهذا المشروع."/>
              <p>يحوّل الاعتماد الطلب إلى المالية لاختيار المصدر وحجزه. يبقى الرصيد والمتاح للصرف كما هما حتى تنفيذ الحجز.</p>
            </>}</ActionDialog>
            <ActionDialog title="إعادة للتعديل" onSubmit={review("RETURN", true)}>{reason}</ActionDialog>
            <ActionDialog title="رفض الطلب" destructive onSubmit={review("REJECT", true)}>{reason}</ActionDialog>
          </>}
          {row.status === "APPROVED" && !openPayment && <>
            {finance && piastres(row.reserved) < piastres(row.outstanding) && <ReserveDialog expense={row}/>}
            {finance && piastres(row.reserved) > 0 && <PaymentIntentDialog expense={row}/>}
            {(owner || finance) && piastres(row.paid) === BigInt(0) && <ActionDialog title="إعادة الطلب للاعتماد" onSubmit={review("REOPEN", true)}>{error =>
              <><p>يُحرر الحجز المتبقي ويعود الطلب للتعديل والاعتماد.</p>{reason(error)}</>}</ActionDialog>}
          </>}
          {!openPayment && !["REJECTED", "CANCELLED"].includes(row.status) && piastres(row.outstanding) > 0 && (finance || (owner && row.status !== "APPROVED")) &&
            <ActionDialog title="إلغاء طلب الصرف" destructive onSubmit={review("CANCEL", true)}>{error =>
              <><p>يُحرر الحجز غير المستخدم وتبقى الدفعات المثبتة في السجل.</p>{reason(error)}</>}</ActionDialog>}
        </div>
      </Section>
      <Section title="بنود الطلب" id="expense-lines"><DataTable headers={["الوصف", "المبلغ"]} rows={row.lines.map(line => [line.description, egp(line.amount)])}/></Section>
      <Section title="مصادر التمويل الفعلية" id="expense-funding"><DataTable headers={["الصندوق", "المصدر", "متبقي الحجز", "مدفوع", "محرر"]} rows={row.reserves.map(reserve => [
        reserve.fund.name,
        reserve.receipt ? <RecordLink href={`/receipts/${reserve.receipt.id}${reserve.allocationId ? "#allocation-" + reserve.allocationId : ""}`}>{ltr(`R-${reserve.receipt.number}`)}</RecordLink>
          : reserve.specificallyAssigned ? "تخصيص مباشر للتحصيل" : "تمويل مجمّع من الصندوق",
        egp(reserve.unused), egp(reserve.paid), egp(reserve.released),
      ])} empty="لم يُحجز تمويل لهذا الطلب."/></Section>
      {row.payments.length > 0 && <Section title="الدفعات" id="expense-payments">{row.payments.map(payment => <PaymentDetail key={payment.id} payment={payment} expense={row} finance={finance}/>)}</Section>}
      <Attachments record={row} path="expenses" canUpload={draft || finance} id="expense-evidence"/>
      <Timeline events={row.events} id="expense-history"/>
    </>;
  }}</Result>;
}
