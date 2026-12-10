"use client";

import { caseStates, getText, NamedOptions, referralStates, type CaseOptions } from "./cases";
import { useApi, useData, type Named, type PageData } from "./api";
import { ActionDialog, DataTable, Field, PageTitle, Pagination, RecordLink, Result, Section, day, integer, ltr, numeric, today, useListLocation } from "./components";

const metricLabels = {
  registered: "الحالات المسجلة", servedCases: "الحالات التي تلقت خدمة", households: "الأسر الفريدة المستفيدة",
  people: "الأفراد الفريدون المستفيدون", deliveries: "عمليات تقديم الخدمة", pending: "الإحالات المنتظرة", overdue: "الإحالات المتأخرة",
  pendingCases: "الحالات المنتظرة", overdueCases: "الحالات المتأخرة", transitions: "الانتقالات بين البرامج",
  empowermentServed: "أفراد تلقوا خدمة تمكين", empowermentAchieved: "أفراد تحقق تمكينهم",
};
type Metric = keyof typeof metricLabels;
type Report = {
  from: string; to: string; deadline: string;
  indicators: Record<Metric, number>; definitions: Record<string, string>;
  quantities: { unit: string; quantity: string }[];
  byState: { state: string; count: number }[];
  groups: { id: string; type: "program" | "project"; name: string; people: number; households: number; deliveries: number }[];
};
type Trace = {
  id?: string; caseId?: string; deliveryId?: string; code: string; project?: string; program?: string; date: string; state?: string;
  quantity?: string; unit?: string; service?: string; outcome?: string;
};
type Estimates = {
  from: string; to: string; definition: string;
  items: { project: Named; field: { name: string }; region: string; periodFrom: string; periodTo: string; people: number; source: string }[];
};
const rangeStart = () => today().slice(0, 4) + "-01-01";

export function BeneficiaryReport({ community = false }: { community?: boolean }) {
  const { session, request, refresh } = useApi();
  const location = useListLocation();
  const role = session!.user.role;
  const aggregateOnly = role === "DIRECTOR" || role === "FUNDRAISER";
  const options = useData<CaseOptions>("/case-options");
  const filters = ["from", "to", "program", "projectId", ...(!aggregateOnly ? ["region"] : []),
    ...(!community && !aggregateOnly ? ["search", "state", "assigneeId"] : [])];
  const params = new URLSearchParams();
  for (const key of filters) {
    const value = location.params.get(key);
    if (value) params.set(key, value);
  }
  const query = params.toString();
  const selected = location.params.get("metric");
  const traceQuery = new URLSearchParams(params);
  if (selected) traceQuery.set("metric", selected);
  traceQuery.set("page", String(location.page));
  const endpoint = community ? "/community-estimates" : "/case-reports";
  const data = useData<Report>(community ? null : endpoint + "?" + query);
  const estimates = useData<Estimates>(community ? endpoint + "?" + query : null);
  const traces = useData<PageData<Trace>>(!community && selected && !aggregateOnly ? "/case-report-trace?" + traceQuery : null);
  const projects = options?.data?.projects ?? [];
  const programs = options?.data?.programs ?? [];
  const resetMetric = (values: Record<string, string>) => location.update({ ...values, metric: "" });
  return <>
    <PageTitle title={community ? "التقديرات المجتمعية" : "تقرير المستفيدين"}/>
    <Section title="تصفية التقرير" action={community && role === "OPERATIONS" && <ActionDialog title="تسجيل تقدير مجتمعي" onSubmit={async form => {
      await request("/community-estimates", { method: "POST", body: { projectId: getText(form, "projectId"), region: getText(form, "region"),
        from: getText(form, "from"), to: getText(form, "to"), people: Number(numeric(getText(form, "people") ?? "")), source: getText(form, "source") } });
      refresh();
    }}>{() => <>
      <Field label="المشروع"><select name="projectId" required><option value="">اختر مشروعًا</option><NamedOptions items={projects.filter(row => row.programFieldId)}/></select></Field>
      <Field label="المنطقة"><input name="region" required maxLength={160}/></Field>
      <Field label="الفترة من"><input type="date" name="from" required defaultValue={today()}/></Field>
      <Field label="الفترة إلى"><input type="date" name="to" required defaultValue={today()}/></Field>
      <Field label="عدد الأشخاص التقديري"><input name="people" required inputMode="numeric"/></Field>
      <Field label="مصدر التقدير"><input name="source" required maxLength={160}/></Field>
    </>}</ActionDialog>}>
      <form key={query} className="stack" onSubmit={event => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        resetMetric(Object.fromEntries(filters.map(key => [key, getText(form, key) ?? ""])));
      }}>
        <div className="form-grid">
          <Field label="من تاريخ"><input type="date" name="from" defaultValue={params.get("from") ?? rangeStart()} required/></Field>
          <Field label="إلى تاريخ"><input type="date" name="to" defaultValue={params.get("to") ?? today()} required/></Field>
          <Field label="البرنامج"><select name="program" defaultValue={params.get("program") ?? ""}><option value="">كل البرامج</option>
            {programs.map(program => <option value={program.id} key={program.id}>{program.unit.name}</option>)}</select></Field>
          <Field label="المشروع"><select name="projectId" defaultValue={params.get("projectId") ?? ""}><option value="">كل المشروعات</option>
            <NamedOptions items={projects}/></select></Field>
          {!aggregateOnly && <Field label="المنطقة"><input name="region" defaultValue={params.get("region") ?? ""} maxLength={160}/></Field>}
          {!community && !aggregateOnly && <>
            <Field label="كود الحالة"><input name="search" dir="ltr" defaultValue={params.get("search") ?? ""} maxLength={160}/></Field>
            <Field label="حالة الإحالة"><select name="state" defaultValue={params.get("state") ?? ""}><option value="">كل الحالات</option>
              {referralStates.map(state => <option key={state} value={state}>{caseStates[state]}</option>)}</select></Field>
            <Field label="مسؤول متابعة الإحالة"><select name="assigneeId" defaultValue={params.get("assigneeId") ?? ""}>
              <option value="">كل المتابعين في نطاقي</option><NamedOptions items={options?.data?.workers ?? []}/>
            </select></Field>
          </>}
        </div>
        <div className="actions"><button className="primary" type="submit">تطبيق الفلاتر</button><button className="secondary" type="button" onClick={location.clear}>إعادة الضبط</button></div>
      </form>
    </Section>
    {community ? <Result result={estimates}>{report => <Section title="تقديرات مستقلة عن سجلات الأفراد" action={
      <a className="secondary" href={"/api/v1/community-estimates.csv?" + query}>تنزيل التقديرات CSV</a>}>
      <p className="subtle">{report.definition}</p><p>{day(report.from)} إلى {day(report.to)}</p>
      <DataTable headers={["المشروع", "المجال", "المنطقة", "الفترة", "الأشخاص التقديريون", "المصدر"]} rows={report.items.map(row => [
        row.project.name, row.field.name, row.region, day(row.periodFrom) + " — " + day(row.periodTo), integer(row.people), row.source,
      ])} empty="لا توجد تقديرات مطابقة."/>
    </Section>}</Result> : <Result result={data}>{report => <>
      <Section title="مؤشرات الفترة" action={<div className="actions">
        <a className="secondary" href={"/api/v1/case-report.csv?" + query}>تنزيل المؤشرات CSV</a>
        {options?.data?.permissions?.exportPersonal && <a className="secondary" href={"/api/v1/case-report.csv?" + new URLSearchParams({ ...Object.fromEntries(params), details: "1" })}>تنزيل تفاصيل المستفيدين CSV</a>}
      </div>}>
        <p className="subtle">{day(report.from)} إلى {day(report.to)} · قياس التأخير حتى {day(report.deadline)}</p>
        <DataTable headers={["المؤشر", "الإجمالي", "تعريف العد"]} rows={(Object.keys(metricLabels) as Metric[]).map(key => [
          metricLabels[key], aggregateOnly || (key === "registered" && role !== "CASE_MANAGER") ? integer(report.indicators[key]) :
            <button key={key} className="secondary" type="button" onClick={() => location.update({ metric: key })} aria-label={"تتبع " + metricLabels[key]}>
              {integer(report.indicators[key])}
            </button>, report.definitions[key] ?? report.definitions.referrals,
        ])}/>
      </Section>
      <div className="form-grid">
        <Section title="الإحالات حسب الحالة"><DataTable headers={["الحالة", "عدد الإحالات"]} rows={report.byState.map(row => [
          caseStates[row.state], aggregateOnly ? integer(row.count) : <button key={row.state} className="secondary" type="button"
            onClick={() => location.update({ state: row.state, metric: "referrals" })}>{integer(row.count)}</button>,
        ])}/></Section>
        <Section title="كميات الخدمة"><DataTable headers={["الوحدة", "الكمية"]} rows={report.quantities.map(row => [row.unit, ltr(row.quantity)])} empty="لا توجد خدمات فعلية في الفترة."/></Section>
      </div>
      <Section title="الأثر حسب البرنامج والمشروع">
        <p className="subtle">يُحسب الإجمالي المؤسسي على المعرفات الفريدة، ويجوز أن يظهر المستفيد نفسه في أكثر من برنامج.</p>
        <DataTable headers={["المستوى", "الاسم", "الأفراد", "الأسر", "عمليات تقديم الخدمة"]} rows={report.groups.map(row => [
          row.type === "program" ? "برنامج" : "مشروع", aggregateOnly ? row.name : <button key={row.id} type="button" className="secondary"
            onClick={() => location.update({ [row.type === "program" ? "program" : "projectId"]: row.id, metric: "deliveries" })}>{row.name}</button>,
          integer(row.people), integer(row.households), integer(row.deliveries),
        ])} empty="لا توجد خدمات مطابقة."/>
      </Section>
    </>}</Result>}
    {!community && selected && !aggregateOnly && <Section title={"السجلات المكوّنة للمؤشر · " + (metricLabels[selected as Metric] ?? "الإحالات")}
      action={<button className="secondary" type="button" onClick={() => location.update({ metric: "" })}>إغلاق التتبع</button>}>
      <Result result={traces}>{result => <>
        <p className="subtle">يعرض التتبع السجلات المكوّنة للعدد. قد تتكرر سطور الخدمة للمستفيد نفسه.</p>
        <DataTable headers={["الحالة", "البرنامج والمشروع", "التاريخ", "الخدمة أو النتيجة"]} rows={result.items.map(row => [
          row.caseId ? <RecordLink href={"/cases/" + row.caseId + (row.deliveryId ? "#service-" + row.deliveryId : "")}>{ltr(row.code)}</RecordLink> :
            row.id ? <RecordLink href={"/case-referrals/" + row.id + (row.deliveryId ? "#service-" + row.deliveryId : "")}>{ltr(row.code)}</RecordLink> : ltr(row.code),
          [row.program, row.project].filter(Boolean).join(" · "), day(row.date), row.service ? [row.service, row.quantity, row.unit].join(" · ")
            : caseStates[row.outcome ?? row.state ?? ""],
        ])} empty="لا توجد سجلات مطابقة."/><Pagination data={result} onPage={location.onPage}/>
      </>}</Result>
    </Section>}
  </>;
}
