"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { useApi, useData, type Named, type Evidence, type PageData, type Tracked } from "./api";
import { ActionDialog, Alert, Attachments, DataTable, Facts, Field, ListControls, PageTitle, Pagination, RecordLink, Result, Section, Timeline, day, integer, ltr, numeric, time, today, useAction, useDocumentAnchor, useListLocation } from "./components";

export const caseStates: Record<string, string> = {
  DRAFT: "مسودة", OPEN: "مفتوحة", CLOSED: "مغلقة", PENDING: "بانتظار القبول", ACCEPTED: "مقبولة · بانتظار التنفيذ",
  RETURNED: "معادة", DELIVERED: "منفذة", TRANSITIONED: "منتقلة", LOW: "منخفضة", NORMAL: "عادية", HIGH: "مرتفعة", URGENT: "عاجلة",
  MONITORING: "متابعة", EMPLOYED: "تم التوظيف", SELF_EMPLOYED: "بدأ العمل المستقل", COMMUNITY_PARTICIPATION: "مشاركة مجتمعية",
  INDIVIDUAL: "فردية", HOUSEHOLD: "أسرية",
};
export type Program = { id: string; unit: { name: string }; fields: { id: string; name: string }[] };
export type CaseOptions = {
  projects: (Named & { programFieldId: string | null; caseLeadId?: string | null })[];
  programs: Program[];
  workers: (Named & { caseAccess?: { notes: boolean; attachments: boolean; exportPersonal: boolean } })[];
  permissions?: { notes: boolean; attachments: boolean; exportPersonal: boolean };
};
type CaseRow = {
  id: string; code: string; title: string; region: string; kind: string; status: string; priority: string;
  nextOn?: string; nextStep?: string; assignee: Named;
};
type FieldRef = { name: string; program: { id: string; unit: { name: string } } };
type Delivery = {
  id: string; deliveredOn: string; service: string; quantity: string; unit: string; result: string; personId?: string | null;
  expense?: { id: string; number: number }; evidenceId?: string; recordedBy: Named;
};
type Referral = Tracked & {
  project: Named; field: FieldRef; followBy: Named; case: Pick<CaseRow, "code" | "region" | "kind" | "status">;
  state: string; referredOn: string; dueOn: string; instructions?: string; returnReason?: string; canDeliver?: boolean;
  deliveries: Delivery[]; services?: (Named & { unit: string })[]; eligiblePeople?: Named[]; expenses?: { id: string; number: number }[];
};
type CaseFile = CaseRow & Tracked & {
  researchedOn?: string; researcher?: Named; needs?: string; priorityReason?: string; plan?: string;
  contact?: string; sensitiveNotes?: string; access: { notes: boolean; attachments: boolean };
  members: { person: Named; relationship?: string }[];
  referrals: (Referral & { personId?: string; reason: string; previousId?: string; previousResult?: string; followBy: Named })[];
  followups: { id: string; happenedOn: string; kind: string; recordedAt?: string; summary?: string; outcome: string;
    result: string; evidence?: string; recordedBy: Named; attachments: Evidence[]; nextOwner?: Named; nextStep?: string; nextOn?: string }[];
};
export const getText = (form: FormData, name: string) => String(form.get(name) ?? "").trim() || undefined;
export const dateValue = (value?: string) => value?.slice(0, 10);
const stateText = (value: string) => caseStates[value] ?? value;
export const referralStates = ["PENDING", "ACCEPTED", "RETURNED", "DELIVERED", "TRANSITIONED"];

export function NamedOptions({ items }: { items: Named[] }) {
  return items.map(item => <option value={item.id} key={item.id}>{item.name}</option>);
}

function Notes({ name, label, value, required }: { name: string; label: string; value?: string; required?: boolean }) {
  return <Field label={label}><textarea name={name} maxLength={1500} defaultValue={value} required={required}/></Field>;
}
function TextField({ name, label, value, required, type }: { name: string; label: string; value?: string; required?: boolean; type?: string }) {
  return <Field label={label}><input name={name} type={type} maxLength={160} defaultValue={value} required={required}/></Field>;
}
function UpdateDialog({ title, path, method = "POST", retrySafe = false, payload, done, children }: {
  title: string; path: string; method?: "POST" | "PATCH"; retrySafe?: boolean;
  payload: (form: FormData) => object; done?: () => void; children: ReactNode;
}) {
  const { request, refresh } = useApi();
  return <ActionDialog title={title} onSubmit={async form => {
    await request(path, { method, body: payload(form), financial: retrySafe });
    refresh(); done?.();
  }}>{() => children}</ActionDialog>;
}

export function CaseList() {
  const location = useListLocation();
  const search = location.params.get("search") ?? "";
  const region = location.params.get("region") ?? "";
  const query = new URLSearchParams({ page: String(location.page), ...(search && { search }), ...(region && { region }) });
  const rows = useData<PageData<CaseRow>>("/cases?" + query);
  return <><PageTitle title="ملفات الحالات" action={<Link className="primary" href="/cases/new">إضافة حالة</Link>}/>
    <Section title="سجل الحالات المكلّف بمتابعتها">
      <form key={search + region} className="toolbar" onSubmit={event => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        location.update({ search: getText(form, "search") ?? "", region: getText(form, "region") ?? "" });
      }}>
        <TextField label="كود الحالة" name="search" value={search}/>
        <TextField label="المنطقة" name="region" value={region}/>
        <button className="secondary" type="submit">بحث</button>
        {(search || region) && <button className="secondary" type="button" onClick={location.clear}>مسح الفلاتر</button>}
      </form>
      <Result result={rows}>{data => <>
        <DataTable headers={["الكود", "الحالة", "المنطقة", "الأولوية", "المتابعة التالية"]} rows={data.items.map(row => [
          <RecordLink href={"/cases/" + row.id}>{ltr(row.code)}</RecordLink>, row.title + " · " + stateText(row.status), row.region,
          stateText(row.priority), day(row.nextOn),
        ])} empty="لا توجد ملفات مطابقة."/><Pagination data={data} onPage={location.onPage}/>
      </>}</Result>
    </Section></>;
}

type NewCaseInput = { kind: string; title: string; region: string; contact?: string; members: { name: string; relationship?: string }[] };
export function CaseNew() {
  const { request, refresh } = useApi();
  const router = useRouter();
  const action = useAction();
  const options = useData<CaseOptions>("/case-options");
  const [kind, setKind] = useState("HOUSEHOLD");
  const [preview, setPreview] = useState<{ input: NewCaseInput; items: CaseRow[] }>();
  return <><PageTitle title="تسجيل حالة" description="راجع السجلات المحتملة قبل إنشاء الملف."/><Alert error={action.error}/>
    {!preview ? <Section title="بيانات التسجيل"><form className="stack" onSubmit={event => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const name = getText(form, "person");
      const input = { kind, title: getText(form, "title")!, region: getText(form, "region")!, contact: getText(form, "contact"),
        members: name ? [{ name, relationship: getText(form, "relationship") }] : [] };
      const query = new URLSearchParams({ title: input.title, ...(name && { person: name }), ...(input.contact && { contact: input.contact }) });
      void action.run(async () => {
        const { items } = await request<{ items: CaseRow[] }>("/case-duplicates?" + query);
        setPreview({ input, items });
      });
    }}>
      <div className="form-grid">
        <Field label="نوع الحالة"><select value={kind} onChange={event => setKind(event.target.value)}><option value="HOUSEHOLD">أسرة</option><option value="INDIVIDUAL">فرد</option></select></Field>
        <TextField label="اسم ملف المتابعة" name="title" required/><TextField label="المنطقة" name="region" required/>
        {options?.data?.permissions?.notes && <TextField label="وسيلة اتصال متاحة" name="contact"/>}
        <TextField label={kind === "HOUSEHOLD" ? "اسم أول فرد في الأسرة" : "اسم المستفيد"} name="person" required={kind === "INDIVIDUAL"}/>
        {kind === "HOUSEHOLD" && <TextField label="صلة القرابة" name="relationship"/>}
      </div>
      <div className="actions"><button className="primary" type="submit" disabled={action.busy}>فحص السجلات المحتملة</button><Link className="secondary" href="/cases">رجوع</Link></div>
    </form></Section> : <Section title="مراجعة السجل السابق">
      <form className="stack" onSubmit={event => {
        event.preventDefault();
        const selection = getText(new FormData(event.currentTarget), "existingCaseId");
        const existingCaseId = selection === "new" ? undefined : selection;
        void action.run(async () => {
          const file = await request<{ id: string }>("/cases", { method: "POST",
            body: { ...preview.input, existingCaseId, members: existingCaseId ? [] : preview.input.members } });
          refresh(); router.push("/cases/" + file.id);
        });
      }}>
        <Facts values={[[ "ملف المتابعة", preview.input.title ], [ "المنطقة", preview.input.region ]]}/>
        <DataTable headers={["الملف المحتمل", "الاسم", "المنطقة"]} rows={preview.items.map(row => [
          <RecordLink href={"/cases/" + row.id}>{ltr(row.code)}</RecordLink>, row.title, row.region,
        ])} empty="لا توجد مطابقة محتملة ضمن الملفات المكلّف بمتابعتها."/>
        {!!preview.items.length && <Field label="هوية المستفيد لهذا الملف">
          <select name="existingCaseId" required defaultValue=""><option value="" disabled>اختر بعد المراجعة</option>
            <option value="new">تسجيل هوية مستقلة بعد المراجعة</option>
            {preview.items.filter(row => row.kind === preview.input.kind).map(row => <option value={row.id} key={row.id}>استخدام نفس المستفيدين من {row.code}</option>)}
          </select></Field>}
        <div className="actions"><button className="primary" type="submit" disabled={action.busy}>إنشاء الملف</button>
          <button type="button" className="secondary" onClick={() => setPreview(undefined)}>تعديل بيانات التسجيل</button></div>
      </form>
    </Section>}
  </>;
}

function ReferralEditor({ file, options, transition }: { file: CaseFile; options: CaseOptions; transition?: boolean }) {
  const [program, setProgram] = useState("");
  const fields = options.programs.find(item => item.id === program)?.fields ?? [];
  const projects = options.projects.filter(row => fields.some(field => field.id === row.programFieldId));
  const path = "/cases/" + file.id + "/referrals";
  return <UpdateDialog title={transition ? "انتقال إلى برنامج آخر" : "إحالة إلى مشروع"} path={path} payload={form => Object.fromEntries(
    [...form.entries()].filter(([, value]) => value !== ""),
  )}>
    {transition && <>
      <Field label="المرحلة السابقة"><select name="previousId" required><option value="">اختر إحالة منفذة</option>
        {file.referrals.filter(ref => ref.state === "DELIVERED").map(ref => <option key={ref.id} value={ref.id}>
          {ref.project.name} · {file.members.find(entry => entry.person.id === ref.personId)?.person.name ?? "الأسرة"}
        </option>)}</select></Field>
      <Notes name="previousResult" label="نتيجة المرحلة السابقة" required/>
    </>}
    <Field label="المستفيد المقصود"><select name="personId" required={file.kind === "INDIVIDUAL"}>
      <option value="">{file.kind === "HOUSEHOLD" ? "الأسرة" : "اختر الفرد"}</option><NamedOptions items={file.members.map(entry => entry.person)}/>
    </select></Field>
    <Field label="البرنامج"><select value={program} onChange={event => setProgram(event.target.value)} required>
      <option value="">اختر البرنامج</option>{options.programs.map(item => <option key={item.id} value={item.id}>{item.unit.name}</option>)}
    </select></Field>
    <Field label="المشروع"><select key={program} name="projectId" required><option value="">اختر المشروع</option>
      {projects.map(row => <option value={row.id} key={row.id}>{row.name} · {fields.find(field => field.id === row.programFieldId)?.name}</option>)}
    </select></Field>
    <Notes name="reason" label={transition ? "سبب الانتقال" : "سبب الإحالة لإدارة الحالات"} required/>
    <Notes name="instructions" label="تعليمات تقديم الخدمة للمشروع"/>
    <div className="form-grid"><TextField name="referredOn" label={transition ? "تاريخ الانتقال" : "تاريخ الإحالة"} type="date" value={today()} required/>
      <TextField name="dueOn" label="الموعد المستهدف" type="date" value={today()} required/></div>
    <Field label="مسؤول متابعة الإحالة"><select name="followById" required defaultValue={file.assignee.id}><NamedOptions items={options.workers}/></select></Field>
  </UpdateDialog>;
}

function ResearchEditor({ file, options }: { file: CaseFile; options: CaseOptions }) {
  const names = ["contact", "researchedOn", "researcherId", "needs", "priorityReason", "sensitiveNotes", "plan", "nextStep", "nextOn"] as const;
  return <UpdateDialog title="تحديث البحث وخطة التدخل" path={"/cases/" + file.id} method="PATCH" payload={form => ({
    title: getText(form, "title"), region: getText(form, "region"), priority: getText(form, "priority"), changeReason: getText(form, "changeReason"),
    ...Object.fromEntries(names.filter(name => name !== "sensitiveNotes" || file.access.notes).map(name => [name, getText(form, name) ?? null])),
  })}>
    <div className="form-grid">
      <TextField name="title" label="اسم الملف" value={file.title} required/><TextField name="region" label="المنطقة" value={file.region} required/>
      <TextField name="researchedOn" label="تاريخ البحث" type="date" value={dateValue(file.researchedOn)}/>
      <Field label="الباحث"><select name="researcherId" defaultValue={file.researcher?.id ?? ""}><option value="">لاحقًا</option><NamedOptions items={options.workers}/></select></Field>
      <Field label="درجة الأولوية"><select name="priority" defaultValue={file.priority}>
        {["LOW", "NORMAL", "HIGH", "URGENT"].map(value => <option key={value} value={value}>{stateText(value)}</option>)}
      </select></Field>
      {file.access.notes && <TextField name="contact" label="وسيلة الاتصال" value={file.contact}/>}
    </div>
    <Notes name="needs" label="الاحتياجات" value={file.needs}/><Notes name="priorityReason" label="سبب الأولوية" value={file.priorityReason}/>
    {file.access.notes && <Notes name="sensitiveNotes" label="ملاحظات البحث الحساسة" value={file.sensitiveNotes}/>}
    <Notes name="plan" label="خطة التدخل" value={file.plan}/><Notes name="changeReason" label="سبب تحديث البحث أو الخطة"/>
    <div className="form-grid"><TextField name="nextStep" label="الخطوة القادمة" value={file.nextStep}/><TextField name="nextOn" label="موعد المتابعة" type="date" value={dateValue(file.nextOn)}/></div>
  </UpdateDialog>;
}

const followupKinds: Record<string, string> = { CALL: "اتصال", VISIT: "زيارة", DOCUMENTS: "مراجعة مستندات", OUTCOME: "متابعة نتيجة" };
const occurrence = (value: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", dateStyle: "short" }).format(new Date(value));

function FollowupEditor({ file, workers }: { file: CaseFile; workers: Named[] }) {
  const { request, refresh } = useApi();
  const router = useRouter();
  const [notice, setNotice] = useState("");
  return <div className="actions"><ActionDialog title="إضافة متابعة" onSubmit={async form => {
    const body = Object.fromEntries([...form.entries()].filter(([, value]) => typeof value === "string" && value !== ""));
    const upload = form.get("file");
    const hasFile = upload instanceof File && upload.size > 0;
    const path = "/cases/" + file.id + (hasFile ? "/followups-with-attachment" : "/followups");
    const multipart = new FormData();
    if (hasFile) {
      multipart.set("details", JSON.stringify(body));
      multipart.set("file", upload);
    }
    const record = await request<{ id: string; reassigned: boolean }>(path, { method: "POST", body: hasFile ? multipart : body });
    setNotice("حُفظت المتابعة وأضيفت إلى سجل الحالة.");
    refresh();
    if (record.reassigned) router.push("/cases");
  }}>{() => <>
    <Field label="نوع المتابعة"><select name="kind">{Object.entries(followupKinds).map(([kind, label]) =>
      <option key={kind} value={kind}>{label}</option>)}</select></Field>
    <TextField name="happenedOn" label="تاريخ حدوث المتابعة" type="date" value={today()} required/>
    <Notes name="summary" label="ملخص ما حصل" required/>
    <Field label="الإحالة"><select name="referralId"><option value="">متابعة عامة للملف</option>{file.referrals.map(row => <option key={row.id} value={row.id}>
      {row.project.name} · {day(row.referredOn)}
    </option>)}</select></Field>
    <Field label="تصنيف النتيجة"><select name="outcome">{["MONITORING", "EMPLOYED", "SELF_EMPLOYED", "COMMUNITY_PARTICIPATION"].map(value =>
      <option key={value} value={value}>{stateText(value)}</option>)}</select></Field>
    <Notes name="result" label="النتيجة" required/><Notes name="evidence" label="دليل النتيجة أو مرجع التحقق"/>
    <TextField name="nextStep" label="الخطوة القادمة"/><TextField name="nextOn" label="موعد المتابعة القادمة" type="date"/>
    <Field label="مسؤول الملف والمتابعة القادمة"><select name="nextOwnerId">
      <option value="">المسؤول الحالي</option><NamedOptions items={workers}/></select></Field>
    {file.access.attachments && <Field label="مرفق المتابعة الاختياري"><input name="file" type="file" accept="application/pdf,image/png,image/jpeg"/></Field>}
  </>}</ActionDialog>{notice && <span role="status">{notice}</span>}</div>;
}

function Services({ rows, people, showBeneficiary = true }: { rows: Delivery[]; people: Named[]; showBeneficiary?: boolean }) {
  return <DataTable rowIds={rows.map(row => "service-" + row.id)} headers={["التاريخ", "الخدمة", "المستفيد", "الكمية", "النتيجة", "المسؤول", "المستندات"]} rows={rows.map(row => [
    day(row.deliveredOn), row.service, showBeneficiary ? (row.personId ? people.find(person => person.id === row.personId)?.name ?? "فرد" : "الأسرة") : "—",
    <span key={row.id}>{ltr(row.quantity)} {row.unit}</span>, row.result, row.recordedBy.name, <div className="actions" key={row.id}>
      {row.expense && ltr("E-" + row.expense.number)}
      {row.evidenceId && <a href={"/api/v1/attachments/" + row.evidenceId}>دليل الخدمة</a>}
    </div>,
  ])} empty="لا توجد خدمات مسجلة."/>
}

export function CaseDetail({ id }: { id: string }) {
  const row = useData<CaseFile>("/cases/" + id);
  useDocumentAnchor(Boolean(row?.data));
  const options = useData<CaseOptions>("/case-options")?.data;
  const router = useRouter();
  return <Result result={row}>{file => {
    const path = "/cases/" + file.id;
    const editable = file.status !== "CLOSED";
    const open = file.status === "OPEN";
    const people = file.members.map(entry => entry.person);
    const latest = file.followups[0];
    const active = file.referrals.filter(row => ["PENDING", "ACCEPTED"].includes(row.state));
    const timeline = [...file.events.filter(event => event.action !== "CASE_FOLLOWUP_RECORDED"),
      ...file.followups.map(row => ({ number: row.id, actor: row.recordedBy,
        action: followupKinds[row.kind], happenedOn: row.happenedOn, createdAt: row.recordedAt ?? "",
        reason: [row.summary, row.result].filter(Boolean).join(" · ") })),
    ].sort((a, b) => {
      const key = (entry: typeof a) => "happenedOn" in entry ? dateValue(entry.happenedOn)! : occurrence(entry.createdAt);
      return key(b).localeCompare(key(a)) || b.createdAt.localeCompare(a.createdAt);
    });
    return <>
      <PageTitle title={"ملف الحالة " + file.code} description={file.title} action={<Link className="secondary" href="/cases">سجل الحالات</Link>}/>
      <Section id="case-status" title="حالة المتابعة" action={<div className="actions">
        <UpdateDialog title={open ? "إغلاق الحالة" : file.status === "DRAFT" ? "فتح الملف بعد البحث" : "إعادة فتح الملف"}
          path={path + "/status"} payload={form => ({ status: open ? "CLOSED" : "OPEN", reason: getText(form, "reason") })}>
          <Notes name="reason" label="سبب تغيير الحالة" required/>
        </UpdateDialog>
        {(options?.workers.length ?? 0) > 1 && <UpdateDialog title="تغيير مسؤول المتابعة" path={path + "/assignment"}
          payload={form => ({ assigneeId: getText(form, "assigneeId"), reason: getText(form, "reason") })} done={() => router.push("/cases")}>
          <Field label="المسؤول الجديد"><select name="assigneeId" required><NamedOptions items={(options?.workers ?? []).filter(user => user.id !== file.assignee.id)}/></select></Field>
          <Notes name="reason" label="سبب الإسناد" required/>
        </UpdateDialog>}
      </div>}><Facts values={[[ "حالة الملف", stateText(file.status) ], [ "نوع الحالة", stateText(file.kind) ], [ "المسؤول", file.assignee.name ],
        [ "المنطقة", file.region ], [ "آخر متابعة", latest?.summary ?? latest?.result ], [ "تاريخ آخر متابعة", day(latest?.happenedOn) ],
        [ "آخر تعديل في الملف", file.events.length ? time(file.events.at(-1)!.createdAt) : undefined ],
        [ "الخطوة القادمة", file.nextStep ], [ "موعدها", day(file.nextOn) ],
        [ "الإحالات النشطة", [...new Set(active.map(row => row.field.program.unit.name + " · " + row.project.name))].join("، ") || "—" ]]}/></Section>
      <Section id="case-research" title="ملخص البحث الميداني" action={editable && options && <ResearchEditor file={file} options={options}/>}>
        <Facts values={[[ "تاريخ البحث", day(file.researchedOn) ], [ "الباحث", file.researcher?.name ], [ "الاحتياجات", file.needs ],
          [ "الأولوية", stateText(file.priority) ], [ "سببها", file.priorityReason ],
          ...(file.access.notes ? [["وسيلة الاتصال", file.contact], ["الملاحظات الحساسة", file.sensitiveNotes]] as [string, string | undefined][] : []) ]}/>
      </Section>
      <Section title="أفراد الأسرة والمستفيدون" action={editable && file.kind === "HOUSEHOLD" && <UpdateDialog title="إضافة فرد" path={path + "/members"}
        payload={form => ({ name: getText(form, "name"), relationship: getText(form, "relationship") })}>
        <TextField name="name" label="اسم الفرد" required/><TextField name="relationship" label="صلة القرابة"/>
      </UpdateDialog>}><DataTable headers={["الاسم", "صلة القرابة"]} rows={file.members.map(entry => [entry.person.name, entry.relationship])} empty="أكمل تسجيل الأفراد من ملف الأسرة."/></Section>
      <Section title="خطة التدخل"><p>{file.plan || "لم تُسجّل خطة التدخل بعد."}</p></Section>
      <Section title="الإحالات والبرامج" action={open && options && <div className="actions">
        <ReferralEditor file={file} options={options}/>{file.referrals.some(ref => ref.state === "DELIVERED") && <ReferralEditor file={file} options={options} transition/>}
      </div>}>
        <DataTable rowIds={file.referrals.map(row => "referral-" + row.id)} headers={["البرنامج والمجال", "المشروع", "المستفيد", "الإحالة / المتابعة", "الحالة", "السبب والنتيجة"]} rows={file.referrals.map(row => [
          row.field.program.unit.name + " · " + row.field.name, row.project.name,
          people.find(person => person.id === row.personId)?.name ?? "الأسرة", <span key={row.id}>{day(row.referredOn)} / {day(row.dueOn)} · {row.followBy.name}</span>,
          stateText(row.state), [row.reason, row.returnReason, row.previousResult].filter(Boolean).join(" · "),
        ])} empty="لم تُرسل إحالات بعد."/>
      </Section>
      <Section title="الخدمات المستلمة"><Services rows={file.referrals.flatMap(item => item.deliveries)} people={people}/></Section>
      <Section id="case-followups" title="المتابعات والنتائج" action={editable && <FollowupEditor file={file} workers={options?.workers ?? []}/>}>
        <DataTable headers={["نوع المتابعة", "تاريخ الحدوث", "الملخص والنتيجة", "الدليل", "سجّلها", "الخطوة القادمة"]} rows={file.followups.map(item => [
          followupKinds[item.kind], day(item.happenedOn), [item.summary, item.result].filter(Boolean).join(" · "), item.evidence,
          item.recordedBy.name + (item.recordedAt ? " · " + time(item.recordedAt) : ""), item.nextStep ? [item.nextStep, day(item.nextOn), item.nextOwner?.name].filter(Boolean).join(" · ") : "—",
        ])} empty="لا توجد متابعات مسجلة."/>
        {file.access.attachments && file.followups.map(item => <details className="phase-detail" key={item.id}>
          <summary>مرفقات {followupKinds[item.kind]} · {day(item.happenedOn)}</summary>
          <Attachments record={{ ...item, events: [] }} path="case-followups" canUpload={editable}/>
        </details>)}
      </Section>
      {file.access.attachments && <Attachments record={file} path="cases" canUpload={editable}/>}
      <Timeline events={timeline}/>
    </>;
  }}</Result>;
}

export function CaseReferrals() {
  const location = useListLocation();
  const search = location.params.get("search") ?? "";
  const state = location.params.get("state") ?? "";
  const query = new URLSearchParams({ page: String(location.page), ...(search && { search }), ...(state && { state }) });
  const rows = useData<PageData<Referral>>("/case-referrals?" + query);
  return <><PageTitle title="إحالات المشروعات"/><Section title="الإحالات ضمن نطاق المشروعات">
    <ListControls key={search} search={search} setSearch={value => location.update({ search: value })} placeholder="كود الحالة"
      onClear={search || state ? location.clear : undefined} filters={<Field label="حالة الإحالة">
        <select value={state} onChange={event => location.update({ state: event.target.value })}><option value="">جميع الحالات</option>
          {referralStates.map(value => <option key={value} value={value}>{stateText(value)}</option>)}</select>
      </Field>}/>
    <Result result={rows}>{data => <><DataTable headers={["كود الحالة", "المشروع", "المنطقة", "مسؤول المتابعة", "حالة الإحالة", "الموعد المستهدف"]} rows={data.items.map(row => [
      <RecordLink href={"/case-referrals/" + row.id}>{ltr(row.case.code)}</RecordLink>, row.project.name, row.case.region, row.followBy.name, stateText(row.state),
      day(row.dueOn) + (dateValue(row.dueOn)! < today() && ["PENDING", "ACCEPTED"].includes(row.state) ? " · متأخرة" : ""),
    ])} empty="لا توجد إحالات مطابقة."/><Pagination data={data} onPage={location.onPage}/></>}</Result>
  </Section></>;
}

function DeliveryFields({ services }: { services: (Named & { unit: string })[] }) {
  const [selected, setSelected] = useState("");
  const entry = services.find(item => item.id === selected);
  return <>
    {!!services.length && <Field label="نوع الخدمة من الدليل"><select name="serviceTypeId" value={selected} onChange={event => setSelected(event.target.value)}>
      <option value="">خدمة غير مدرجة</option>{services.map(item => <option value={item.id} key={item.id}>{item.name} · {item.unit}</option>)}
    </select></Field>}
    <div className="form-grid">
      {!entry && <TextField name="service" label="نوع الخدمة" required/>}
      <TextField name="deliveredOn" label="تاريخ تقديم الخدمة" value={today()} type="date" required/>
      <TextField name="quantity" label="الكمية" value="1" required/>
      {entry ? <p>وحدة القياس {entry.unit}</p> : <TextField name="unit" label="وحدة القياس" required/>}
    </div>
  </>;
}

export function CaseReferralDetail({ id }: { id: string }) {
  const path = "/case-referrals/" + id;
  const result = useData<Referral>(path);
  useDocumentAnchor(Boolean(result?.data));
  return <Result result={result}>{row => {
    const reviewing = row.canDeliver && row.case.status === "OPEN" && row.state === "PENDING";
    const delivering = row.canDeliver && row.case.status === "OPEN" && ["ACCEPTED", "DELIVERED"].includes(row.state);
    const people = row.eligiblePeople ?? [];
    return <>
      <PageTitle title={"إحالة " + row.case.code} description={row.project.name} action={<Link className="secondary" href="/case-referrals">قائمة الإحالات</Link>}/>
      <Section title="تفاصيل تقديم الخدمة" action={reviewing && <div className="actions">
        {["ACCEPTED", "RETURNED"].map(decision => <UpdateDialog key={decision} title={decision === "ACCEPTED" ? "قبول الإحالة" : "إعادة الإحالة"}
          path={path + "/review"} payload={form => ({ decision, reason: getText(form, "reason") })}>
          <Notes name="reason" label="سبب القرار" required={decision === "RETURNED"}/>
        </UpdateDialog>)}
      </div>}><Facts values={[[ "حالة الإحالة", stateText(row.state) ], [ "المنطقة", row.case.region ], [ "البرنامج", row.field.program.unit.name ],
        [ "مجال العمل", row.field.name ], [ "متابع الإحالة", row.followBy.name ], [ "تاريخ الإحالة", day(row.referredOn) ], [ "الموعد المستهدف", day(row.dueOn) ],
        [ "تعليمات تقديم الخدمة", row.instructions ], [ "سبب الإعادة", row.returnReason ]]}/></Section>
      <Section title="الخدمات المنفذة" action={delivering && <UpdateDialog title="تسجيل تقديم الخدمة" path={path + "/deliveries"} retrySafe
        payload={form => ({ ...Object.fromEntries([...form.entries()].filter(([, value]) => value !== "")), quantity: numeric(getText(form, "quantity") ?? "") })}>
        <Field label="المستفيد الفعلي"><select name="personId" defaultValue={people.length === 1 ? people[0].id : ""} required={row.case.kind === "INDIVIDUAL" || people.length === 1}>
          <option value="">{row.case.kind === "HOUSEHOLD" ? "الأسرة مباشرة" : "اختر المستفيد"}</option><NamedOptions items={people}/></select></Field>
        <DeliveryFields services={row.services ?? []}/>
        <Notes name="result" label="نتيجة تقديم الخدمة" required/>
        <Field label="طلب صرف مرتبط"><select name="expenseId"><option value="">بدون ربط مالي</option>
          {row.expenses?.map(expense => <option key={expense.id} value={expense.id}>E-{expense.number}</option>)}</select></Field>
        <Field label="المستند المؤيد"><select name="evidenceId"><option value="">بدون مستند</option>
          {row.attachments.map(file => <option key={file.id} value={file.id}>{file.filename}</option>)}</select></Field>
      </UpdateDialog>}>
        <Services rows={row.deliveries} people={people} showBeneficiary={row.canDeliver}/>
        {!!row.deliveries.length && <p className="subtle">العمليات المسجلة {integer(row.deliveries.length)}</p>}
      </Section>
      {row.canDeliver && <Attachments record={row} path="case-referrals" canUpload={delivering}/>}
    </>;
  }}</Result>;
}
