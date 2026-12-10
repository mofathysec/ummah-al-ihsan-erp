"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";
import { useApi, useData, type Evidence, type Event, type Named } from "./api";
import { ActionDialog, Alert, Attachments, DataTable, Facts, Field, PageTitle, Result, Section, Timeline, day, integer, ltr, numeric, time, today, useAction } from "./components";
import { dateValue, getText, NamedOptions, type Program } from "./cases";

type Options = { programs: Program[]; staff: (Named & { role: string })[]; wellStages: string[] };
export type ProjectDefinition = {
  id: string; name: string; code?: string | null; purpose: string; location?: string | null; draft: boolean;
  lead: Named | null; programFieldId?: string | null; endDate?: string | null; target: string | null;
};
type Phase = {
  id: string; name: string; position: number; state: string; owner: Named | null; expectedOn?: string; startedOn?: string;
  finishedOn?: string; updatedAt: string; blocker?: string; nextStep?: string; version: number; attachments: Evidence[];
};
type Update = {
  id: string; happenedOn: string; createdAt: string; summary: string; nextStep?: string; dueOn?: string; stage?: { name: string };
  condition: string; reason?: string; recordedBy: Named; attachments: Evidence[];
};
type Progress = {
  project: { code?: string; location?: string; lead?: Named; programField?: { name: string; program: { unit: { name: string } } } };
  current?: { condition: string; reason?: string }; stages: Phase[]; updates: Update[]; editable: boolean; staff: Named[];
  services: { service: string; unit: string; _count: { _all: number }; _sum: { quantity: string } }[];
};
const phases: Record<string, string> = { NOT_STARTED: "لم تبدأ", IN_PROGRESS: "جارية", BLOCKED: "متعطلة", COMPLETED: "مكتملة" };
const clean = (form: FormData) => Object.fromEntries([...form.entries()].filter(([, value]) => typeof value === "string" && value.trim()));
const phaseDate = (value?: string) => day(value ?? undefined);

export function ProjectForm({ initial, done }: { initial?: ProjectDefinition; done?: () => void }) {
  const { request, refresh } = useApi();
  const router = useRouter();
  const options = useData<Options>("/project-work-options");
  const action = useAction();
  const [useWell, setUseWell] = useState(false);
  const [draft, setDraft] = useState(initial?.draft ?? false);
  const [template, setTemplate] = useState("");
  const [land, setLand] = useState(false);
  const applyTemplate = (enabled: boolean, purchase: boolean) => {
    const stages = [...(options?.data?.wellStages ?? [])];
    if (purchase) stages.splice(3, 0, "شراء الأرض عند الحاجة");
    setTemplate(enabled ? stages.join("\n") : "");
  };
  return <>
    {!initial && <PageTitle title="مشروع جديد"/>}
    <Section title={initial ? "تعديل تعريف المشروع" : "بيانات المشروع"}>
      <Alert error={action.error ?? options?.error}/>
      <form className="stack" onSubmit={event => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const body = { ...clean(form), code: (getText(form, "code") ?? "").toUpperCase(),
          target: getText(form, "target") ? numeric(getText(form, "target")!) : undefined,
          draft, stages: initial ? undefined : template.split("\n").map(line => line.trim()).filter(Boolean) };
        void action.run(async () => {
          const saved = await request<{ id: string }>(initial ? "/project-directory/" + initial.id : "/project-directory",
            { method: initial ? "PATCH" : "POST", body, financial: !initial });
          refresh();
          if (initial) done?.();
          else router.push("/projects/" + saved.id);
        });
      }}>
        <div className="form-grid">
          <Field label="اسم المشروع"><input name="name" required maxLength={160} defaultValue={initial?.name}/></Field>
          <Field label="كود المشروع" hint="حروف لاتينية وأرقام، مثل WELL-NOUR"><input name="code" dir="ltr" required maxLength={40} defaultValue={initial?.code ?? ""}/></Field>
          <Field label="البرنامج ومجال العمل"><select name="fieldId" required={!draft} defaultValue={initial?.programFieldId ?? ""}>
            <option value="">اختر المجال</option>{options?.data?.programs.map(program => <optgroup key={program.id} label={program.unit.name}>
              <NamedOptions items={program.fields}/></optgroup>)}</select></Field>
          <Field label="مسؤول المشروع"><select name="leadId" required={!draft} defaultValue={initial?.lead?.id ?? ""}>
            <option value="">حدد المسؤول</option><NamedOptions items={options?.data?.staff.filter(user => user.role === "PROJECT_LEAD") ?? []}/></select></Field>
          <Field label="الموقع"><input name="location" required={!draft} maxLength={160} defaultValue={initial?.location ?? ""}/></Field>
          <Field label="موعد الإنجاز المتوقع"><input type="date" name="endDate" required={!draft} defaultValue={dateValue(initial?.endDate ?? undefined)}/></Field>
          <Field label="المستهدف التمويلي بالجنيه"><input name="target" inputMode="decimal" dir="ltr" defaultValue={initial?.target ?? ""}/></Field>
        </div>
        <Field label="وصف مختصر"><textarea name="purpose" maxLength={1500} required={!draft} defaultValue={initial?.purpose}/></Field>
        {(!initial || initial.draft) && <label className="check-option"><input type="checkbox" checked={draft} onChange={event => setDraft(event.target.checked)}/>حفظ كمسودة</label>}
        {!initial && <>
          <label className="check-option"><input type="checkbox" checked={useWell} onChange={event => { setUseWell(event.target.checked); applyTemplate(event.target.checked, land); }}/>استخدام قالب مراحل البئر</label>
          {useWell && <label className="check-option"><input type="checkbox" checked={land} onChange={event => { setLand(event.target.checked); applyTemplate(true, event.target.checked); }}/>إضافة شراء الأرض عند الاحتياج</label>}
          <Field label="مراحل التنفيذ" hint="يمكن تعديل القالب. اكتب كل مرحلة في سطر."><textarea value={template} onChange={event => setTemplate(event.target.value)}/></Field>
        </>}
        <div className="actions">
          <button className="primary" type="submit" disabled={action.busy || !options?.data}>{draft ? "حفظ المسودة" : "حفظ المشروع"}</button>
          {initial ? <button type="button" className="secondary" onClick={done}>رجوع</button> : <Link className="secondary" href="/projects">دليل المشروعات</Link>}
        </div>
      </form>
    </Section>
  </>;
}

function PhaseHistory({ id }: { id: string }) {
  const history = useData<Event[]>("/project-stages/" + id + "/history");
  return <Result result={history}>{events => <Timeline events={events}/>}</Result>;
}

function PhaseEditor({ phase, staff }: { phase: Phase; staff: Named[] }) {
  const { request, refresh } = useApi();
  const editVersion = useRef(phase.version);
  return <ActionDialog title="تحديث المرحلة" onOpen={() => { editVersion.current = phase.version; }} onSubmit={async form => {
    await request("/project-stages/" + phase.id, { method: "PATCH", body: { ...clean(form), version: editVersion.current } });
    refresh();
  }}>{() => <>
    <Field label="اسم المرحلة"><input name="name" required defaultValue={phase.name} maxLength={160}/></Field>
    <Field label="حالة المرحلة"><select name="state" defaultValue={phase.state}>
      {Object.entries(phases).map(([state, label]) => <option value={state} key={state}>{label}</option>)}</select></Field>
    <Field label="مسؤول المرحلة"><select name="ownerId" defaultValue={phase.owner?.id ?? ""}>
      <option value="">غير محدد</option><NamedOptions items={staff}/></select></Field>
    <Field label="الموعد المتوقع"><input name="expectedOn" type="date" defaultValue={dateValue(phase.expectedOn)}/></Field>
    <Field label="البدء الفعلي"><input name="startedOn" type="date" defaultValue={dateValue(phase.startedOn)}/></Field>
    <Field label="الإنجاز الفعلي"><input name="finishedOn" type="date" defaultValue={dateValue(phase.finishedOn)}/></Field>
    <Field label="سبب التعطل"><textarea name="blocker" maxLength={1500} defaultValue={phase.blocker}/></Field>
    <Field label="الخطوة المطلوبة"><input name="nextStep" maxLength={160} defaultValue={phase.nextStep}/></Field>
    {phase.state === "COMPLETED" && <Field label="سبب إعادة فتح المرحلة"><textarea name="reopenReason" maxLength={1500}/></Field>}
  </>}</ActionDialog>;
}

function PhaseRow({ phase, editable, staff }: { phase: Phase; editable: boolean; staff: Named[] }) {
  const [history, setHistory] = useState(false);
  return <details className="phase-detail">
    <summary><strong>{integer(phase.position)} · {phase.name}</strong><span>{phases[phase.state]}</span></summary>
    <Facts values={[
      ["مسؤول المرحلة", phase.owner?.name], ["الموعد المتوقع", phaseDate(phase.expectedOn)], ["البدء الفعلي", phaseDate(phase.startedOn)],
      ["الإنجاز الفعلي", phaseDate(phase.finishedOn)], ["آخر تعديل", time(phase.updatedAt)], ["سبب التعطل", phase.blocker], ["الخطوة المطلوبة", phase.nextStep],
    ]}/>
    <div className="actions">
      {editable && <PhaseEditor phase={phase} staff={staff}/>}
      <button type="button" className="secondary" aria-expanded={history} onClick={() => setHistory(!history)}>تاريخ المرحلة</button>
    </div>
    {history && <PhaseHistory id={phase.id}/>}
    {(editable || !!phase.attachments.length) && <Attachments record={{ ...phase, events: [] }} path="project-stages" canUpload={editable}/>}
  </details>;
}

export function ProjectExecution({ id, initial, funding, overview }: { id: string; initial: ProjectDefinition; funding: ReactNode; overview: ReactNode }) {
  const { request, refresh, session } = useApi();
  const result = useData<Progress>("/project-progress/" + id);
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState("");
  const data = result?.data;
  if (!data) return <>{funding}<Result result={result}>{() => null}</Result>{overview}</>;
  const stages = data.stages;
  const completed = stages.filter(row => row.state === "COMPLETED").length;
  const current = stages.find(row => row.state === "BLOCKED" || row.state === "IN_PROGRESS") ?? stages.find(row => row.state !== "COMPLETED");
  const latest = data.updates[0];
  const lastPhase = stages.filter(row => row.version > 0).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  const staff = data.staff ?? [];
  return <>
    <div className="project-overview-grid">{funding}
      <Section title="تقدّم التنفيذ" action={<div className="actions">
        {data.editable && session?.user.role === "OPERATIONS" &&
          <button type="button" className="secondary" onClick={() => setEditing(!editing)}>تعديل بيانات المشروع</button>}
        {data.editable && <ActionDialog title="إضافة تحديث" onSubmit={async form => {
          await request("/project-progress/" + id + "/updates", { method: "POST", body: clean(form), financial: true });
          setNotice("حُفظ التحديث وأضيف إلى سجل المشروع."); refresh();
        }}>{() => <>
          <Field label="تاريخ حدوث التحديث"><input type="date" name="happenedOn" required defaultValue={today()}/></Field>
          <Field label="المرحلة المرتبطة"><select name="stageId"><option value="">تحديث عام</option><NamedOptions items={stages}/></select></Field>
          <Field label="آخر تطور"><textarea name="summary" maxLength={1500} required/></Field>
          <Field label="الحالة التشغيلية"><select name="condition"><option value="NORMAL">متابعة عادية</option><option value="WAITING_FUNDING">في انتظار تمويل</option></select></Field>
          <Field label="سبب انتظار التمويل"><textarea name="reason" maxLength={1500}/></Field>
          <Field label="الخطوة القادمة"><input name="nextStep" maxLength={160}/></Field>
          <Field label="موعد الخطوة القادمة"><input name="dueOn" type="date"/></Field>
        </>}</ActionDialog>}
        {data.editable && current && <PhaseEditor key={current.id} phase={current} staff={staff}/>}
      </div>}>
        {notice && <p role="status">{notice}</p>}
        <Facts values={[
          ["كود المشروع", data.project.code ? ltr(data.project.code) : "لم يُسجّل كود"], ["الموقع", data.project.location],
          ["البرنامج والمجال", data.project.programField && data.project.programField.program.unit.name + " · " + data.project.programField.name],
          ["المرحلة الحالية", current ? current.name + " · " + phases[current.state] : stages.length ? "التنفيذ مكتمل" : "لم تُضف مراحل تنفيذ"],
          ["إنجاز المراحل", stages.length ? `اكتملت ${integer(completed)} من ${integer(stages.length)} مراحل` : "—"],
          ["المسؤول", current?.owner?.name ?? data.project.lead?.name],
          ["آخر تطور", latest?.summary ?? (lastPhase && `${lastPhase.name} · ${phases[lastPhase.state]}`)],
          ["تاريخه", phaseDate(latest?.happenedOn ?? lastPhase?.updatedAt)],
          ["مرحلة آخر تحديث", latest?.stage?.name ?? lastPhase?.name],
          ["الخطوة القادمة", latest?.nextStep ?? current?.nextStep], ["موعدها", phaseDate(latest?.dueOn ?? current?.expectedOn)],
          ...(data.current?.condition === "WAITING_FUNDING" ? [["الحالة التشغيلية", "في انتظار تمويل"], ["سبب الانتظار", data.current.reason]] as [string, string | undefined][] : []),
        ]}/>
      </Section>
    </div>
    {overview}
    {editing && <ProjectForm initial={initial} done={() => { setEditing(false); setNotice("حُفظت بيانات المشروع."); }}/>}
    <Section title="مراحل المشروع" action={data.editable && <ActionDialog title="إضافة مرحلة" onSubmit={async form => {
      await request("/project-progress/" + id + "/stages", { method: "POST", body: clean(form) }); refresh();
    }}>{() => <>
      <Field label="اسم المرحلة"><input name="name" required maxLength={160}/></Field>
      <Field label="مسؤول المرحلة"><select name="ownerId" defaultValue={initial.lead?.id ?? ""}><option value="">مسؤول المشروع</option><NamedOptions items={staff}/></select></Field>
      <Field label="الموعد المتوقع"><input name="expectedOn" type="date"/></Field>
    </>}</ActionDialog>}>
      {stages.length ? <><ol className="execution-steps" aria-label="مراحل التنفيذ">{stages.map(phase =>
        <li key={phase.id} aria-current={phase.id === current?.id ? "step" : undefined}><strong>{integer(phase.position)}</strong>
          <span>{phase.name}</span><small>{phases[phase.state]}</small></li>)}</ol>
        {stages.map(phase => <PhaseRow key={phase.id} phase={phase} editable={data.editable} staff={staff}/>)}</> :
        <p className="subtle">لم تُسجّل مراحل لهذا المشروع بعد.</p>}
    </Section>
    {!!data.updates.length && <Section title="سجل تحديثات المشروع">{data.updates.map(update =>
      <details key={update.id} className="phase-detail"><summary>{phaseDate(update.happenedOn)} · {update.summary}</summary>
        <Facts values={[["سجّله", update.recordedBy.name], ["وقت التسجيل", time(update.createdAt)], ["المرحلة", update.stage?.name],
          ["الخطوة القادمة", update.nextStep], ["موعدها", phaseDate(update.dueOn)], ["سبب الانتظار", update.reason]]}/>
        {(data.editable || !!update.attachments.length) && <Attachments record={{ ...update, events: [] }} path="project-updates" canUpload={data.editable}/>}
      </details>)}</Section>}
    <Section title="الخدمات المقدمة في المشروع"><DataTable headers={["الخدمة", "عدد عمليات التسليم", "الكمية", "الوحدة"]} rows={data.services.map(row => [
      row.service, integer(row._count._all), ltr(row._sum.quantity), row.unit,
    ])} empty="لا توجد خدمات مقدّمة مسجّلة."/></Section>
  </>;
}
