"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { isFinance, readsFinance, useApi, useData, type Fund, type JournalLink, type Named, type PageData, type Tracked, type Treasury } from "./api";
import { ActionDialog, Alert, Attachments, Badge, DataTable, Facts, Field, FieldError, ListControls, PageTitle, Pagination, RecordLink, Result, Section, Timeline, day, egp, labels, ltr, numeric, today, useAction } from "./components";

type Donor = Named & { phone?: string; note?: string };
type Campaign = Named & { purpose: string };
type Pledge = { id: string; number: number; amount: string; collected: string; outstanding: string; donorId?: string; campaignId?: string; donor?: Named; campaign?: Named; date: string };
type Receipt = Tracked & {
  number: number; date: string; amount: string; method: string; treasuryId: string; treasury: Treasury; reference: string;
  instruction?: string; donorId?: string; campaignId?: string; pledgeId?: string; donor?: Named; campaign?: Named;
  status: string; nextRole?: string; creator: Named; journal?: JournalLink & { reversal?: JournalLink };
  allocations: { id: string; fundId: string; fund: Fund; amount: string; pooled: boolean }[];
  uses: { id: string; amount: string; released: string; expense: { id: string; number: number; purpose: string }; uses: { payment: { id: string; reference?: string; status: string } }[] }[];
};

function query(page: number, search: string, status = "", pending = false) {
  return new URLSearchParams({ page: String(page), search, status, ...(pending ? { pending: "1" } : {}) });
}

export function ReceiptList({ pending = false }: { pending?: boolean }) {
  const { session } = useApi();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const receipts = useData<PageData<Receipt>>("/receipts?" + query(page, search, status, pending));
  return <>
    <PageTitle title={pending ? "تحصيلات تنتظر التأكيد" : "التحصيلات"} description="راجع حالة التحصيل وتوزيع المبلغ على الصناديق."
      action={session?.user.role === "FUNDRAISER" && <Link className="primary" href="/receipts/new">تسجيل تحصيل</Link>}/>
    <Section title="سجل التحصيلات"><ListControls search={search} setSearch={value => { setPage(1); setSearch(value); }} status={status}
      setStatus={pending ? undefined : value => { setPage(1); setStatus(value); }} statuses={["DRAFT", "SUBMITTED", "RETURNED", "CONFIRMED", "REVERSED"]}
      placeholder="اسم المتبرع أو المرجع أو الرقم"/>
      <Result result={receipts}>{data => <><DataTable headers={["التحصيل", "المتبرع", "التاريخ", "المبلغ", "الحالة", "الخطوة التالية"]} rows={data.items.map(row => [
        <RecordLink href={`/receipts/${row.id}`}>{ltr(`R-${row.number}`)}</RecordLink>, row.donor?.name ?? "فاعل خير",
        day(row.date), egp(row.amount), <Badge value={row.status}/>, row.nextRole ? labels[row.nextRole] : "—",
      ])} empty={pending ? "لا توجد تحصيلات بانتظار التأكيد." : "لا توجد تحصيلات مطابقة. يمكنك بدء تحصيل من صفحة تنمية الموارد."}/>
        <Pagination data={data} onPage={setPage}/></>}</Result></Section>
  </>;
}

export function ReceiptDetail({ id }: { id: string }) {
  const { session, request, refresh } = useApi();
  const receipt = useData<Receipt>("/receipts/" + id);
  return <Result result={receipt}>{row => {
    const user = session!.user;
    const finance = isFinance(user.role);
    const draft = row.creator.id === user.id && ["DRAFT", "RETURNED"].includes(row.status);
    const write = async (action: string, body?: unknown, financial?: boolean) => {
      await request(`/receipts/${id}/${action}`, { method: "POST", body, financial });
      refresh();
    };
    return <>
      <PageTitle title={`تحصيل R-${row.number}`} description={row.donor?.name ?? "فاعل خير"} action={<Badge value={row.status}/>}/>
      <Section title="بيانات التحصيل">
        <Facts values={[["المبلغ", egp(row.amount)], ["تاريخ التحصيل", day(row.date)], ["الخزينة", row.treasury.name],
          ["طريقة التحصيل", labels[row.method]], ["المرجع", ltr(row.reference)], ["الحملة", row.campaign?.name],
          ["تعليمات المتبرع", row.instruction], ["الخطوة التالية", row.nextRole && labels[row.nextRole]],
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
      <Section title="توزيع التحصيل"><DataTable headers={["الصندوق", "المبلغ", "طريقة التمويل"]} rows={row.allocations.map(item => [
        item.fund.name, egp(item.amount), item.pooled ? "تمويل مجمّع" : "تخصيص مباشر للتحصيل",
      ])}/></Section>
      {readsFinance(user.role) && <Section title="استخدامات التخصيص المباشر"><DataTable headers={["الطلب", "المبلغ المخصص", "المحرر", "مراجع الدفع"]}
        rows={row.uses.map(item => [
          <RecordLink href={`/expenses/${item.expense.id}`}>{item.expense.purpose}</RecordLink>, egp(item.amount), egp(item.released),
          item.uses.filter(use => use.payment.reference).map(use => <span className="reference" key={use.payment.id}>{ltr(use.payment.reference!)} · {labels[use.payment.status]}</span>),
        ])} empty="لا توجد مصروفات مرتبطة بتخصيص مباشر لهذا التحصيل."/></Section>}
      <Attachments record={row} path="receipts" canUpload={draft || finance}/>
      <Timeline events={row.events}/>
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
  const lookups = [treasuries, funds, donors, campaigns, pledges];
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
            <Field label={`الصندوق ${position + 1}`}><select name={"fund-" + index} required defaultValue={initial?.allocations[index]?.fundId ?? ""}>
              <option value="">اختر الصندوق</option>{funds?.data?.map(fund => <option key={fund.id} value={fund.id}>{fund.name}</option>)}</select></Field>
            <Field label={`المبلغ الموزع ${position + 1}`}><input name={"split-" + index} inputMode="decimal" dir="ltr" required defaultValue={initial?.allocations[index]?.amount}/></Field>
            <Field label={`طريقة التخصيص ${position + 1}`}><select name={"mode-" + index} defaultValue={initial && initial.allocations[index]?.pooled === false ? "direct" : "pooled"}>
              <option value="pooled">تمويل مجمّع</option><option value="direct">تخصيص مباشر للتحصيل</option></select></Field>
            {splits.length > 1 && <button type="button" className="secondary" onClick={() => setSplits(values => values.filter(value => value !== index))}>إزالة</button>}
          </div>)}
          <button type="button" className="secondary" disabled={splits.length >= 30} onClick={() => { setSplits(values => [...values, sequence]); setSequence(sequence + 1); }}>إضافة توزيع</button>
        </fieldset>
        <div className="actions"><button type="submit" className="primary" disabled={action.busy || lookups.some(value => !value?.data)}>حفظ التحصيل</button>
          <Link className="secondary" href={initial ? "/receipts/" + initial.id : "/receipts"}>رجوع</Link></div>
      </form></Section>
  </>;
}

export function FundraisingRegister({ tab }: { tab: "donors" | "campaigns" | "pledges" }) {
  const { session, request, refresh } = useApi();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const donors = useData<PageData<Donor>>("/donors?" + query(tab === "donors" ? page : 1, search));
  const campaigns = useData<Campaign[]>("/campaigns");
  const pledges = useData<PageData<Pledge>>(tab === "pledges" ? "/pledges?" + query(page, search) : null);
  const editing = session?.user.role === "FUNDRAISER";
  const title = { donors: "المتبرعون", campaigns: "الحملات", pledges: "التعهدات" }[tab];
  const save = (record?: Named) => async (form: FormData) => {
    const data = Object.fromEntries(form);
    if (tab === "pledges") {
      data.amount = numeric(String(data.amount));
      if (!data.donorId) delete data.donorId;
      if (!data.campaignId) delete data.campaignId;
    } else data.active = data.active === "true" ? "true" : "false";
    for (const key of ["phone", "note"]) if (!data[key]) delete data[key];
    await request("/" + tab + (record ? "/" + record.id : ""), {
      method: record ? "PATCH" : "POST", body: tab === "pledges" ? data : {
        ...data, active: data.active === "true", ...(tab === "donors" && { phone: data.phone ?? null, note: data.note ?? null }),
      },
    });
    refresh();
  };
  const editor = (record?: Donor | Campaign) => <ActionDialog title={record ? "تعديل البيانات" : { donors: "إضافة متبرع", campaigns: "إضافة حملة", pledges: "تسجيل تعهد" }[tab]} onSubmit={save(record)}>{error =>
    tab === "pledges" ? <>
      <Field label="المتبرع"><select name="donorId"><option value="">فاعل خير</option>{donors?.data?.items.filter(row => row.active).map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></Field>
      <Field label="الحملة"><select name="campaignId"><option value="">دون حملة</option>{campaigns?.data?.filter(row => row.active).map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></Field>
      <Field label="مبلغ التعهد" name="amount" error={error}><input name="amount" inputMode="decimal" dir="ltr" required/></Field>
      <Field label="تاريخ التعهد" name="date" error={error}><input type="date" name="date" defaultValue={today()} required/></Field>
      <Field label="ملاحظات"><textarea name="note" maxLength={1500}/></Field>
    </> : <>
      <Field label="الاسم" name="name" error={error}><input name="name" defaultValue={record?.name} required maxLength={160}/></Field>
      {tab === "campaigns" ? <Field label="الغرض" name="purpose" error={error}>
        <textarea name="purpose" defaultValue={(record as Campaign | undefined)?.purpose} required maxLength={1500}/></Field>
        : <><Field label="الهاتف"><input name="phone" type="tel" dir="ltr" defaultValue={(record as Donor | undefined)?.phone} maxLength={160}/></Field>
          <Field label="ملاحظات"><textarea name="note" defaultValue={(record as Donor | undefined)?.note} maxLength={1500}/></Field></>}
      <Field label="الحالة"><select name="active" defaultValue={record?.active === false ? "false" : "true"}><option value="true">نشط</option><option value="false">غير نشط</option></select></Field>
    </>}</ActionDialog>;

  return <><PageTitle title={title} action={editing && editor()}/><Section title={`سجل ${title}`}>
    {tab !== "campaigns" && <ListControls search={search} setSearch={value => { setSearch(value); setPage(1); }} placeholder="اسم المتبرع أو الحملة"/>}
    {tab === "donors" && <Result result={donors}>{data => <><DataTable headers={["الاسم", "الهاتف", "الحالة", "الإجراء"]} rows={data.items.map(row => [
      row.name, row.phone && ltr(row.phone), row.active ? "نشط" : "غير نشط", editing && editor(row),
    ])}/><Pagination data={data} onPage={setPage}/></>}</Result>}
    {tab === "campaigns" && <Result result={campaigns}>{data => <DataTable headers={["الحملة", "الغرض", "الحالة", "الإجراء"]} rows={data.map(row => [
      row.name, row.purpose, row.active ? "نشطة" : "غير نشطة", editing && editor(row),
    ])}/>}</Result>}
    {tab === "pledges" && <Result result={pledges}>{data => <><DataTable headers={["رقم التعهد", "المتبرع", "الحملة", "المتعهد به", "المحصّل المؤكد", "المتبقي"]} rows={data.items.map(row => [
      ltr("PL-" + row.number), row.donor?.name ?? "فاعل خير", row.campaign?.name ?? "—", egp(row.amount), egp(row.collected), egp(row.outstanding),
    ])}/><Pagination data={data} onPage={setPage}/></>}</Result>}
  </Section></>;
}
