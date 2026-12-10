"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { isFinance, readsFinance, useApi, useData, type Fund, type JournalLink, type Named, type PageData, type Tracked, type Treasury } from "./api";
import { ActionDialog, Alert, Attachments, Badge, DataTable, DocumentSummary, Facts, Field, FieldError, ListBack, ListControls, PageTitle, Pagination, RecordLink, Result, ResultCount, Section, Timeline, day, egp, integer, labels, ltr, numeric, today, useAction, useDocumentAnchor, useListLocation } from "./components";

type Donor = Named & { number: number; kind: string; phone?: string; note?: string };
type Campaign = Named & { purpose: string };
type Pledge = { monthly: boolean; id: string; number: number; amount: string; collected: string; outstanding: string; donorId?: string; campaignId?: string; donor?: Named; campaign?: Named & { purpose?: string }; fundNames: string[]; date: string };
export type Receipt = Tracked & {
  number: number; date: string; amount: string; method: string; treasuryId: string; treasury: Treasury; reference: string;
  instruction?: string; donorId?: string; campaignId?: string; pledgeId?: string; donor?: Named; campaign?: Named & { purpose?: string }; fundNames: string[];
  status: string; nextRole?: string; creator: Named; journal?: JournalLink & { reversal?: JournalLink };
  allocations: { id: string; fundId: string; fund: Fund; amount: string; pooled: boolean; projectId?: string; project?: Named }[];
  uses: { id: string; amount: string; released: string; expense: { id: string; number: number; purpose: string }; uses: { payment: { id: string; number: number; reference?: string; status: string } }[] }[];
};

function query(page: number, search: string, status = "", pending = false) {
  return new URLSearchParams({ page: String(page), search, status, ...(pending ? { pending: "1" } : {}) });
}


type ReceiptFilters = { page: number; search: string; status: string; fund: string; anonymous: boolean; from: string; to: string };
type SavedReceiptList = { filters: ReceiptFilters; scrollY: number; scrollX: number };
const receiptLists = new Map<string, SavedReceiptList>();
const defaultReceiptFilters = { page: 1, search: "", status: "", fund: "", anonymous: false, from: "", to: "" };

export function ReceiptList({ pending = false }: { pending?: boolean }) {
  const { session } = useApi();
  const scope = session!.user.id + (pending ? ":inbox" : ":all");
  const params = useSearchParams();
  const saved = useRef(receiptLists.get(scope));
  const [filters, setFilters] = useState(saved.current?.filters ?? defaultReceiptFilters);
  const { page, search, status, fund, anonymous, from, to } = filters;
  const initialStatus = params.get("status");
  useEffect(() => {
    if (initialStatus) setFilters({ ...defaultReceiptFilters, status: initialStatus });
  }, [initialStatus]);
  const update = (partial: Partial<ReceiptFilters>) => setFilters(current => ({ ...current, page: 1, ...partial }));
  const table = useRef<HTMLDivElement>(null);
  const filter = query(page, numeric(search), status, pending);
  if (fund) filter.set("fundId", fund);
  if (anonymous) filter.set("anonymous", "1");
  if (from) filter.set("from", from);
  if (to) filter.set("to", to);
  const receipts = useData<PageData<Receipt>>("/receipts?" + filter);
  const funds = useData<Fund[]>("/funds");
  const restored = useRef(false);
  useEffect(() => {
    if (!receipts?.data || restored.current || !saved.current) return;
    const { scrollY, scrollX } = saved.current;
    const frame = requestAnimationFrame(() => {
      restored.current = true;
      window.scrollTo({ top: scrollY, behavior: "instant" });
      table.current?.querySelector(".table-wrap")?.scrollTo({ left: scrollX });
    });
    return () => cancelAnimationFrame(frame);
  }, [receipts?.data]);

  function remember() {
    receiptLists.set(scope, { filters, scrollY: window.scrollY, scrollX: table.current?.querySelector(".table-wrap")?.scrollLeft ?? 0 });
  }

  return <>
    <PageTitle title={pending ? "تحصيلات تنتظر التأكيد" : "التحصيلات"} description="راجع حالة التحصيل وتوزيع المبلغ على الصناديق."
      action={session?.user.role === "FUNDRAISER" && <Link className="primary" href="/receipts/new">تسجيل تحصيل</Link>}/>
    <Section title="سجل التحصيلات" action={receipts?.data && <span className="queue-count">{integer(receipts.data.count)} تحصيل</span>}>
      <ListControls search={search} setSearch={value => update({ search: value })} status={status}
        setStatus={pending ? undefined : value => update({ status: value })} statuses={["DRAFT", "SUBMITTED", "RETURNED", "CONFIRMED", "REVERSED"]}
        key={search} onClear={search || status || fund || anonymous || from || to ? () => setFilters(defaultReceiptFilters) : undefined}
        filters={<>
          <Field label="الصندوق"><select value={fund} onChange={event => update({ fund: event.target.value })}>
            <option value="">كل الصناديق</option>{funds?.data?.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
          </select></Field>
          <Field label="من تاريخ"><input type="date" value={from} max={to || undefined} onChange={event => update({ from: event.target.value })}/></Field>
          <Field label="إلى تاريخ"><input type="date" value={to} min={from || undefined} onChange={event => update({ to: event.target.value })}/></Field>
          <label className="check-option"><input type="checkbox" checked={anonymous} onChange={event => update({ anonymous: event.target.checked })}/> مجهولو الهوية فقط</label>
        </>}
        placeholder="اسم المتبرع أو المرجع أو الرقم"/>
      <div ref={table} className="queue-table">
        <Result result={receipts}>{data => <>
          <ResultCount count={data.count} visible={data.items.length}/>
          {(from || to) && <p className="subtle">فترة التحصيل {from && "من " + day(from)} {to && "إلى " + day(to)}</p>}
          <DataTable headers={["رقم التحصيل", "المتبرع", "التاريخ", "المبلغ", "الصناديق", "الحالة", "المسجّل", "جهة المتابعة", "الإجراء التالي"]}
            rows={data.items.map(row => [
              <RecordLink href={`/receipts/${row.id}${pending ? "?from=inbox" : ""}`} onNavigate={remember}>{ltr(`R-${row.number}`)}</RecordLink>,
              row.donor?.name ?? "فاعل خير", day(row.date), egp(row.amount), row.fundNames.join("، "), <Badge value={row.status}/>,
              row.creator.name, row.status === "SUBMITTED" ? "فريق المالية" : row.nextRole ? row.creator.name : "—",
              row.status === "SUBMITTED" ? "مراجعة التحصيل وتأكيده" : row.nextRole ? "استكمال التحصيل وإرساله" : "—",
            ])} empty={pending ? "لا توجد تحصيلات بانتظار التأكيد تطابق عوامل التصفية." : "لا توجد تحصيلات مطابقة."}/>
          <Pagination data={data} onPage={value => update({ page: value })}/>
        </>}</Result>
      </div>
    </Section>
  </>;
}

export function ReceiptDetail({ id }: { id: string }) {
  const { session, request, refresh } = useApi();
  const receipt = useData<Receipt>("/receipts/" + id);
  const fromInbox = useSearchParams().get("from") === "inbox";
  useDocumentAnchor(Boolean(receipt?.data));
  return <Result result={receipt}>{row => {
    const user = session!.user;
    const finance = isFinance(user.role);
    const draft = row.creator.id === user.id && ["DRAFT", "RETURNED"].includes(row.status);
    const write = async (action: string, body?: unknown, financial?: boolean) => {
      await request(`/receipts/${id}/${action}`, { method: "POST", body, financial });
      refresh();
    };
    return <>
      <DocumentSummary title={`تحصيل R-${row.number}`} purpose={row.donor?.name ?? "فاعل خير"} amount={row.amount} status={row.status} next={row.nextRole}
        action={<Link className="secondary" href={`/receipts/${id}/print`}>معاينة طباعة الإيصال</Link>}
        links={<>
          <Link href={fromInbox ? "/receipts/inbox" : "/receipts"}>{fromInbox ? "العودة إلى قائمة التأكيد" : "العودة إلى التحصيلات"}</Link>
          <a href="#allocations">توزيع التحصيل</a><a href="#receipt-evidence">المستندات</a><a href="#receipt-history">سجل الأحداث</a>
          {readsFinance(user.role) && <a href="#receipt-uses">الاستخدامات</a>}
          {row.journal && readsFinance(user.role) && <Link href={`/journals/${row.journal.id}`}>القيد المحاسبي</Link>}
        </>}/>
      <Section title="بيانات التحصيل">
        <Facts values={[["تاريخ التحصيل", day(row.date)], ["الخزينة", row.treasury.name],
          ["طريقة التحصيل", labels[row.method]], ["المرجع", ltr(row.reference)], ["الحملة", row.campaign?.name],
          ["تعليمات المتبرع", row.instruction],
          ["القيد", row.journal && readsFinance(user.role) && <RecordLink href={`/journals/${row.journal.id}`}>{ltr(`J-${row.journal.number}`)}</RecordLink>]]}/>
        <div className="actions">
          {draft && <><Link className="primary" href={`/receipts/${id}/edit`}>تعديل التحصيل</Link>
            <ActionDialog title="إرسال إلى المالية" onSubmit={() => write("submit")}>{() => <p>سيُرسل التحصيل بقيمة {egp(row.amount)} للمراجعة.</p>}</ActionDialog></>}
          {finance && row.status === "SUBMITTED" && <>
            <ActionDialog title="تأكيد التحصيل" onSubmit={() => write("confirm", {}, true)}>{() =>
              <p>سيُرحَّل {egp(row.amount)} إلى {row.treasury.name} ويصبح التوزيع أدناه متاحاً للتمويل.</p>}</ActionDialog>
            <ActionDialog title="إعادة التحصيل" onSubmit={form => write("return", { reason: form.get("reason") })}>{error =>
              <Field label="سبب الإعادة" name="reason" error={error}><textarea name="reason" required maxLength={1500}/></Field>}</ActionDialog>
          </>}
        </div>
      </Section>
      <Section title="توزيع التحصيل" id="allocations"><DataTable rowIds={row.allocations.map(item => "allocation-" + item.id)} headers={["الصندوق", "المبلغ", "طريقة التمويل", "المشروع"]} rows={row.allocations.map(item => [
        item.fund.name, egp(item.amount), item.pooled ? "تمويل مجمّع" : "تخصيص مباشر للتحصيل", item.project?.name,
      ])}/></Section>
      {readsFinance(user.role) && <Section title="استخدامات التخصيص المباشر" id="receipt-uses"><DataTable headers={["الطلب", "المبلغ المخصص", "المحرر", "مراجع الدفع"]}
        rows={row.uses.map(item => [
          <RecordLink href={`/expenses/${item.expense.id}`}>{item.expense.purpose}</RecordLink>, egp(item.amount), egp(item.released),
          item.uses.map(use => <div className="reference" key={use.payment.id}>
            <RecordLink href={`/expenses/${item.expense.id}#payment-${use.payment.id}`}>
              {ltr(`P-${use.payment.number}`)}{use.payment.reference && <> · {ltr(use.payment.reference)}</>} · {labels[use.payment.status]}
            </RecordLink>
          </div>),
        ])} empty="لا توجد مصروفات مرتبطة بتخصيص مباشر لهذا التحصيل."/></Section>}
      <Attachments record={row} path="receipts" canUpload={draft || finance} id="receipt-evidence"/>
      <Timeline events={row.events} id="receipt-history"/>
    </>;
  }}</Result>;
}

export function ReceiptForm({ id }: { id?: string }) {
  const source = useData<Receipt>(id ? "/receipts/" + id : null);
  if (id) return <Result result={source}>{row => <ReceiptEditor initial={row}/>}</Result>;
  return <ReceiptEditor/>;
}

function ReceiptEditor({ initial }: { initial?: Receipt }) {
  const { request } = useApi();
  const router = useRouter();
  const action = useAction();
  const [splits, setSplits] = useState(() => initial?.allocations.map((_, index) => index) ?? [0]);
  const [sequence, setSequence] = useState(splits.length);
  const [donorSearch, setDonorSearch] = useState("");
  const [selectedDonor, setDonor] = useState(initial?.donorId ?? "");
  const [selectedCampaign, setCampaign] = useState(initial?.campaignId ?? "");
  const [selectedPledge, setPledge] = useState(initial?.pledgeId ?? "");
  const treasuries = useData<Treasury[]>("/treasuries");
  const funds = useData<Fund[]>("/funds");
  const donors = useData<PageData<Donor>>("/donors?" + query(1, donorSearch));
  const campaigns = useData<Campaign[]>("/campaigns");
  const pledges = useData<PageData<Pledge>>("/pledges?" + query(1, donorSearch));
  const projects = useData<Named[]>("/fundraising-projects");
  const lookups = [treasuries, funds, donors, campaigns, pledges, projects];
  return <>
    <PageTitle title={initial ? "تعديل التحصيل" : "تسجيل تحصيل"} description="أدخل بيانات التحصيل وتعليمات المتبرع، ثم وزّع المبلغ على الصناديق."/>
    <Section title="بيانات الإيصال"><Alert error={action.error ?? lookups.find(value => value?.error)?.error}/>
      <form className="stack" onSubmit={event => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const fields = Object.fromEntries(form);
        const data = {
          date: fields.date, amount: numeric(String(fields.amount)), method: fields.method, treasuryId: fields.treasuryId,
          reference: fields.reference, instruction: fields.instruction || undefined, donorId: selectedDonor || undefined,
          campaignId: selectedCampaign || undefined, pledgeId: selectedPledge || undefined,
          allocations: splits.map(index => ({
            fundId: fields["fund-" + index], amount: numeric(String(fields["split-" + index])), pooled: fields["mode-" + index] === "pooled",
            projectId: fields["project-" + index] || undefined,
          })),
        };
        void action.run(async () => {
          const saved = await request<{ id: string }>(initial ? "/receipts/" + initial.id : "/receipts", { method: initial ? "PATCH" : "POST", body: data });
          router.push("/receipts/" + saved.id);
        });
      }}>
        <div className="form-grid">
          <Field label="تاريخ التحصيل" name="date" error={action.error}><input type="date" name="date" required defaultValue={initial?.date.slice(0, 10) ?? today()}/></Field>
          <Field label="المبلغ بالجنيه" name="amount" error={action.error}><input name="amount" inputMode="decimal" dir="ltr" required defaultValue={initial?.amount}/></Field>
          <Field label="طريقة التحصيل" name="method" error={action.error}><select name="method" defaultValue={initial?.method ?? "CASH"}>
            {["CASH", "BANK_TRANSFER", "CHEQUE"].map(value => <option key={value} value={value}>{labels[value]}</option>)}</select></Field>
          <Field label="الخزينة" name="treasuryId" error={action.error}><select name="treasuryId" defaultValue={initial?.treasuryId ?? ""} required>
            <option value="">اختر الخزينة</option>{treasuries?.data?.filter(row => row.active || row.id === initial?.treasuryId).map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></Field>
          <Field label="مرجع التحصيل" name="reference" error={action.error}><input name="reference" dir="auto" required maxLength={160} defaultValue={initial?.reference}/></Field>
          <Field label="بحث المتبرع أو التعهد"><input type="search" value={donorSearch} onChange={event => setDonorSearch(event.target.value)} placeholder="أدخل جزءاً من الاسم"/></Field>
          <Field label="المتبرع" name="donorId" error={action.error}><select value={selectedDonor} onChange={event => { setDonor(event.target.value); setPledge(""); }}>
            <option value="">فاعل خير</option>
            {selectedDonor && !donors?.data?.items.some(row => row.id === selectedDonor) && <option value={selectedDonor}>{initial?.donor?.name ?? "متبرع التعهد"}</option>}
            {donors?.data?.items.filter(row => row.active || row.id === selectedDonor).map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></Field>
          <Field label="الحملة" name="campaignId" error={action.error}><select value={selectedCampaign} onChange={event => { setCampaign(event.target.value); setPledge(""); }}>
            <option value="">دون حملة</option>{campaigns?.data?.filter(row => row.active || row.id === selectedCampaign).map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></Field>
          <Field label="تعهد مرتبط" name="pledgeId" error={action.error}><select value={selectedPledge} onChange={event => {
            setPledge(event.target.value);
            const pledge = pledges?.data?.items.find(row => row.id === event.target.value);
            if (pledge) { setDonor(pledge.donorId ?? ""); setCampaign(pledge.campaignId ?? ""); }
          }}><option value="">دون تعهد</option>
            {selectedPledge && !pledges?.data?.items.some(row => row.id === selectedPledge) && <option value={selectedPledge}>التعهد المرتبط</option>}
            {pledges?.data?.items.map(row => <option key={row.id} value={row.id}>{`PL-${row.number} · ${row.donor?.name ?? "فاعل خير"} · ${egp(row.outstanding)}`}</option>)}</select></Field>
        </div>
        <Field label="تعليمات المتبرع الأصلية" name="instruction" error={action.error}>
          <textarea name="instruction" maxLength={1500} defaultValue={initial?.instruction}/></Field>
        <fieldset><legend>توزيع المبلغ</legend><FieldError error={action.error} name="allocations"/>
          {splits.map((index, position) => <div className="form-row" key={index}>
            <AllocationFields index={index} position={position + 1} funds={funds?.data ?? []} projects={projects?.data ?? []}
              initial={initial?.allocations[index]}/>
            {splits.length > 1 && <button type="button" className="secondary" onClick={() => setSplits(values => values.filter(value => value !== index))}>إزالة</button>}
          </div>)}
          <button type="button" className="secondary" disabled={splits.length >= 30} onClick={() => { setSplits(values => [...values, sequence]); setSequence(sequence + 1); }}>إضافة توزيع</button>
        </fieldset>
        <div className="actions"><button type="submit" className="primary" disabled={action.busy || lookups.some(value => !value?.data)}>حفظ التحصيل</button>
          <Link className="secondary" href={initial ? "/receipts/" + initial.id : "/receipts"}>رجوع</Link></div>
      </form></Section>
  </>;
}

function AllocationFields({ index, position, funds, projects, initial }: {
  index: number; position: number; funds: Fund[]; projects: Named[]; initial?: Receipt["allocations"][number];
}) {
  const [fundId, setFund] = useState(initial?.fundId ?? "");
  const [projectId, setProject] = useState(initial?.projectId ?? "");
  const [mode, setMode] = useState(initial?.pooled === false ? "direct" : "pooled");
  const fund = funds.find(row => row.id === fundId);
  const eligible = projects.filter(project => !fund?.restriction || fund.projects.some(link => link.projectId === project.id));
  return <>
    <Field label={`الصندوق ${position}`}><select name={"fund-" + index} required value={fundId}
      onChange={event => { setFund(event.target.value); setProject(""); }}>
      <option value="">اختر الصندوق</option>{funds.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
    </select></Field>
    <Field label={`المبلغ الموزع ${position}`}><input name={"split-" + index} inputMode="decimal" dir="ltr" required defaultValue={initial?.amount}/></Field>
    <Field label={`طريقة التخصيص ${position}`}><select name={"mode-" + index} value={mode} onChange={event => setMode(event.target.value)}>
      <option value="pooled" disabled={!!projectId}>تمويل مجمّع</option><option value="direct">تخصيص مباشر للتحصيل</option>
    </select></Field>
    <Field label={`المشروع المخصص ${position}`}><select name={"project-" + index} value={projectId} onChange={event => {
      setProject(event.target.value);
      if (event.target.value) setMode("direct");
    }}>
      <option value="">حسب تخصيص الصندوق</option>
      {initial?.project && !eligible.some(item => item.id === initial.project?.id) && <option value={initial.project.id}>{initial.project.name}</option>}
      {eligible.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
    </select></Field>
  </>;
}

export function FundraisingRegister({ tab }: { tab: "donors" | "campaigns" | "pledges" }) {
  const { session, request, refresh } = useApi();
  const location = useListLocation();
  const search = location.params.get("search") ?? "";
  const kind = location.params.get("kind") ?? "";
  const active = location.params.get("active") ?? "";
  const donorQuery = new URLSearchParams({ page: String(tab === "donors" ? location.page : 1), search: tab === "donors" ? numeric(search) : "",
    ...(kind && { kind }), ...(active && { active }) });
  const donors = useData<PageData<Donor>>(tab !== "campaigns" ? "/donors?" + donorQuery : null);
  const campaigns = useData<Campaign[]>(tab !== "donors" ? "/campaigns" : null);
  const pledges = useData<PageData<Pledge>>(tab === "pledges" ? "/pledges?" + query(location.page, search) : null);
  const projects = useData<Named[]>(tab === "pledges" ? "/fundraising-projects" : null);
  const editing = session?.user.role === "FUNDRAISER";
  const title = { donors: "المتبرعون", campaigns: "الحملات", pledges: "التعهدات" }[tab];
  const register = { donors: "سجل المتبرعين", campaigns: "سجل الحملات", pledges: "سجل التعهدات" }[tab];
  const save = (record?: Named) => async (form: FormData) => {
    const data = Object.fromEntries(form);
    if (tab === "pledges") {
      data.amount = numeric(String(data.amount));
      if (!data.donorId) delete data.donorId;
      if (!data.campaignId) delete data.campaignId;
      if (!data.projectId) delete data.projectId;
    } else data.active = data.active === "true" ? "true" : "false";
    for (const key of ["phone", "note"]) if (!data[key]) delete data[key];
    await request("/" + tab + (record ? "/" + record.id : ""), {
      method: record ? "PATCH" : "POST", body: tab === "pledges" ? { ...data, monthly: form.get("monthly") === "on" } : {
        ...data, active: data.active === "true", ...(tab === "donors" && { phone: data.phone ?? null, note: data.note ?? null }),
      },
    });
    refresh();
  };
  const editor = (record?: Donor | Campaign) => <ActionDialog title={record ? "تعديل البيانات" : { donors: "إضافة متبرع", campaigns: "إضافة حملة", pledges: "تسجيل تعهد" }[tab]} onSubmit={save(record)}>{error =>
    tab === "pledges" ? <>
      <Field label="المتبرع"><select name="donorId"><option value="">فاعل خير</option>{donors?.data?.items.filter(row => row.active).map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></Field>
      <Field label="الحملة"><select name="campaignId"><option value="">دون حملة</option>{campaigns?.data?.filter(row => row.active).map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></Field>
      <Field label="المشروع المرتبط بالتعهد"><select name="projectId"><option value="">دون مشروع</option>
        {projects?.data?.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></Field>
      <Field label="مبلغ التعهد" name="amount" error={error}><input name="amount" inputMode="decimal" dir="ltr" required/></Field>
      <Field label="تاريخ التعهد" name="date" error={error}><input type="date" name="date" defaultValue={today()} required/></Field>
      <Field label="ملاحظات"><textarea name="note" maxLength={1500}/></Field>
      <label className="check-option"><input type="checkbox" name="monthly"/> تعهد شهري</label>
    </> : <>
      <Field label="الاسم" name="name" error={error}><input name="name" defaultValue={record?.name} required maxLength={160}/></Field>
      {tab === "campaigns" ? <Field label="الغرض" name="purpose" error={error}>
        <textarea name="purpose" defaultValue={(record as Campaign | undefined)?.purpose} required maxLength={1500}/></Field>
        : <><Field label="نوع المتبرع"><select name="kind" defaultValue={(record as Donor | undefined)?.kind ?? "INDIVIDUAL"}>
          <option value="INDIVIDUAL">فرد</option><option value="ORGANIZATION">جهة داعمة</option></select></Field><Field label="الهاتف"><input name="phone" type="tel" dir="ltr" defaultValue={(record as Donor | undefined)?.phone} maxLength={160}/></Field>
          <Field label="ملاحظات"><textarea name="note" defaultValue={(record as Donor | undefined)?.note} maxLength={1500}/></Field></>}
      <Field label="الحالة"><select name="active" defaultValue={record?.active === false ? "false" : "true"}><option value="true">نشط</option><option value="false">غير نشط</option></select></Field>
    </>}</ActionDialog>;

  return <><PageTitle title={title} action={editing && editor()}/><Section title={register}>
    {tab !== "campaigns" && <ListControls key={search} search={search} setSearch={value => location.update({ search: value })}
      onClear={search || kind || active ? location.clear : undefined}
      placeholder={tab === "donors" ? "اسم المتبرع أو رقمه" : "اسم المتبرع أو الحملة"}
      filters={tab === "donors" && <>
        <Field label="نوع المتبرع"><select value={kind} onChange={event => location.update({ kind: event.target.value })}><option value="">الكل</option>
          <option value="INDIVIDUAL">فرد</option><option value="ORGANIZATION">جهة داعمة</option></select></Field>
        <Field label="الحالة"><select value={active} onChange={event => location.update({ active: event.target.value })}><option value="">الكل</option>
          <option value="yes">نشط</option><option value="no">غير نشط</option></select></Field>
      </>}/>}
    {tab === "donors" && <Result result={donors}>{data => <><ResultCount count={data.count} visible={data.items.length}/>
      <DataTable headers={["الاسم", "رقم المتبرع", "النوع", "الحالة", "الإجراء"]} rows={data.items.map(row => [
        <RecordLink href={location.record(row.id)}>{row.name}</RecordLink>, ltr(`D-${row.number}`), labels[row.kind],
        row.active ? "نشط" : "غير نشط", editing && editor(row),
      ])}/><Pagination data={data} onPage={location.onPage}/></>}</Result>}
    {tab === "campaigns" && <Result result={campaigns}>{data => <DataTable headers={["الحملة", "الغرض", "الحالة", "الإجراء"]} rows={data.map(row => [
      row.name, row.purpose, row.active ? "نشطة" : "غير نشطة", editing && editor(row),
    ])}/>}</Result>}
    {tab === "pledges" && <Result result={pledges}>{data => <><DataTable headers={["رقم التعهد", "المتبرع", "الحملة", "الدورية", "المتعهد به", "المحصّل المؤكد", "المتبقي"]} rows={data.items.map(row => [
      ltr("PL-" + row.number), row.donor?.name ?? "فاعل خير", row.campaign?.name ?? "—", row.monthly ? "شهري" : "مرة واحدة", egp(row.amount), egp(row.collected), egp(row.outstanding),
    ])}/><Pagination data={data} onPage={location.onPage}/></>}</Result>}
  </Section></>;
}

type DonorHistory = { id: string; number: number; amount: string; date: string; status: string };
export function DonorDetail({ id }: { id: string }) {
  const location = useListLocation();
  const { session } = useApi();
  const rows = useData<PageData<DonorHistory> & {
    donor: Donor; confirmed: string; lastReceipt?: string; outstanding: string; projects: Named[];
  }>(`/donors/${id}?page=${location.page}`);
  return <Result result={rows}>{data => <>
    <PageTitle title={data.donor.name} description={labels[data.donor.kind]}/>
    <div className="actions"><ListBack base="/donors" label="العودة إلى المتبرعين"/></div>
    <Section title="ملخص المتبرع">
      <Facts values={[
        ["رقم المتبرع", ltr(`D-${data.donor.number}`)], ["التبرعات المؤكدة", egp(data.confirmed)],
        ["آخر تحصيل مؤكد", day(data.lastReceipt)], ["المتبقي من التعهدات", egp(data.outstanding)],
      ]}/>
      <p className="subtle">الإجماليات لكل الفترات وفق التحصيلات المسموح لحسابك بالاطلاع عليها.</p>
      {data.projects.length > 0 && <ul className="files">{data.projects.map(project => <li key={project.id}>
        {session && readsFinance(session.user.role) ? <RecordLink href={`/projects/${project.id}`}>{project.name}</RecordLink> : project.name}
      </li>)}</ul>}
    </Section>
    <Section title="سجل الإيصالات"><ResultCount count={data.count} visible={data.items.length}/>
      <DataTable headers={["الإيصال", "التاريخ", "المبلغ", "الحالة"]} rows={data.items.map(row => [
        <RecordLink href={`/receipts/${row.id}`}>{ltr(`R-${row.number}`)}</RecordLink>, day(row.date), egp(row.amount), <Badge value={row.status}/>,
      ])}/><Pagination data={data} onPage={location.onPage}/>
    </Section>
  </>}</Result>;
}
