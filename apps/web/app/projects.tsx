"use client";

import Link from "next/link";
import { ProjectExecution, type ProjectDefinition } from "./project-progress";
import { useApi, useData, type Named, type PageData } from "./api";
import { Badge, DataTable, Facts, Field, ListBack, ListControls, PageTitle, Pagination, RecordLink, Result, ResultCount, Section, day, egp, integer, labels, ltr, piastres, useListLocation } from "./components";

type Balance = { received: string; paid: string; reserved: string; remaining: string; available: string };
type Project = Named & ProjectDefinition & {
  purpose: string; state: string; lead: Named | null; department: Named; startDate: string | null; endDate: string | null;
  target: string | null; totals: Balance | null; collected: string | null;
};
type Overview = {
  pledges: { promised: string; collected: string; outstanding: string } | null;
  project: Project; totals: Balance | null; collected: string | null; asOf: string; canSeeMovements: boolean;
  pending: { id: string; number: number; purpose: string; approvers: Named[] }[]; states: { status: string; count: number }[];
};
type Category = "COLLECTED" | "FUNDING" | "PAID" | "RESERVED" | "REMAINING" | "AVAILABLE";
type Movement = {
  kind: "FUNDING" | "PAID" | "RESERVED"; id: string; date: string; fund: string; amount: string;
  receiptId?: string; expenseId?: string; paymentId?: string; number?: number; purpose?: string;
};
type Records = { id: string; number: number; purpose: string; amount: string; status: string };
type Evidence = { id: string; filename: string; createdAt: string; kind: string };

const categories: Record<Category, { label: string; amount: keyof Balance | "collected" }> = {
  COLLECTED: { label: "المحصّل المؤكد", amount: "collected" },
  FUNDING: { label: "التمويل المتاح للمشروع قبل الصرف", amount: "received" },
  PAID: { label: "المدفوع المرحّل", amount: "paid" },
  RESERVED: { label: "المحجوز ولم يُدفع", amount: "reserved" },
  REMAINING: { label: "المتبقي بعد الدفع", amount: "remaining" },
  AVAILABLE: { label: "متاح للصرف", amount: "available" },
};
const projectStates = ["PLANNED", "IN_PROGRESS", "COMPLETED"];

function scopeLabel(asOf: string) {
  return `الحركات المثبتة حتى ${day(asOf)} · بالجنيه المصري`;
}

export function ProjectDirectory() {
  const { session } = useApi();
  const location = useListLocation();
  const search = location.params.get("search") ?? "";
  const state = location.params.get("state") ?? "";
  const leadId = location.params.get("leadId") ?? "";
  const progress = location.params.get("progress") ?? "";
  const query = new URLSearchParams({ page: String(location.page), search, ...(state && { state }), ...(leadId && { leadId }), ...(progress && { progress }) });
  const rows = useData<PageData<Project> & { leads: Named[]; asOf: string }>("/project-directory?" + query);
  const finance = !["HR", "SYSADMIN"].includes(session!.user.role);
  return <>
    <PageTitle title="المشروعات" description="ابحث بالاسم أو اختر حالة التنفيذ ومسؤول المشروع." action={session?.user.role === "OPERATIONS" ? <Link className="primary" href="/projects/new">مشروع جديد</Link> : session?.user.role === "SYSADMIN" &&
      <Link className="secondary" href="/project-settings">إدارة المشروعات</Link>}/>
    <Section title="دليل المشروعات">
      <ListControls key={search} search={search} setSearch={value => location.update({ search: value })} placeholder="اسم المشروع"
        status={state} setStatus={value => location.update({ state: value })} statuses={projectStates}
        onClear={search || state || leadId || progress ? location.clear : undefined}
        filters={<><Field label="متابعة المشروع"><select value={progress} onChange={event => location.update({ progress: event.target.value })}>
          <option value="">كل المشروعات</option>{finance && <option value="FUNDRAISING">يجمع تمويلًا</option>}<option value="BLOCKED">متعطل</option>
          <option value="LATE">متأخر</option><option value="COMPLETE">مكتمل</option>
        </select></Field><Field label="مسؤول المشروع"><select value={leadId} onChange={event => location.update({ leadId: event.target.value })}>
          <option value="">جميع المسؤولين</option>
          {rows?.data?.leads.map(lead => <option key={lead.id} value={lead.id}>{lead.name}</option>)}
        </select></Field></>}/>
      <Result result={rows}>{data => <>
        {finance && <p className="subtle">{scopeLabel(data.asOf)}</p>}
        <ResultCount count={data.count} visible={data.items.length}/>
        <div className={finance ? "project-directory-table" : "project-directory-table project-directory-organization"}>
          <DataTable headers={["المشروع", "الحالة", "المسؤول", ...(finance ? ["المحصّل المؤكد", "متاح للصرف"] : [])]}
            rows={data.items.map(project => [
              <RecordLink href={location.record(project.id)}>{project.name}</RecordLink>, <Badge value={project.draft ? "DRAFT" : project.state}/>, project.lead?.name ?? "—",
              ...(finance ? [egp(project.collected ?? undefined), egp(project.totals?.available)] : []),
            ])}/>
        </div>
        <Pagination data={data} onPage={location.onPage}/>
      </>}</Result>
    </Section>
  </>;
}

export function ProjectDetail({ id }: { id: string }) {
  const location = useListLocation();
  const overview = useData<Overview>("/project-directory/" + id);
  const tab = location.params.get("tab") ?? "overview";
  const category = location.params.get("kind") as Category | null;
  const kind = category && Object.hasOwn(categories, category) ? category : "AVAILABLE";
  return <Result result={overview}>{data => {
    const { project, totals } = data;
    const collected = data.collected ?? "0.00";
    const target = project.target ? piastres(project.target) : 0n;
    const net = piastres(collected);
    const percent = target > 0n ? Number((net * 10000n + target / 2n) / target) / 100 : undefined;
    const ratio = percent === undefined ? undefined : new Intl.NumberFormat("ar-EG", { maximumFractionDigits: 2 }).format(percent) + "٪";
    const difference = (value: bigint) => (value / 100n).toString() + "." + (value % 100n).toString().padStart(2, "0");
    const base = "/projects/" + id;
    const href = (selected: string, movement?: Category) => {
      const query = new URLSearchParams();
      const saved = location.params.get("fromList");
      if (saved) query.set("fromList", saved);
      if (selected !== "overview") query.set("tab", selected);
      if (movement) query.set("kind", movement);
      return base + (query.size ? "?" + query : "");
    };
    const funding = <Section title="جمعنا كام من كام؟">
      <div className="funding-progress">
        <Facts values={[
          ["المحصّل المؤكد", data.canSeeMovements ? <RecordLink href={href("finance", "COLLECTED")}>{egp(collected)}</RecordLink> : egp(collected)],
          ["المستهدف", target > 0n ? egp(project.target!) : "لم يُحدد مستهدف تمويلي"],
          ["المتبقي جمعه", target > 0n ? egp(difference(net >= target ? 0n : target - net)) : "—"],
          ...(target > 0n && net > target ? [["الفائض", egp(difference(net - target))]] as [string, string][] : []),
        ]}/>
        {ratio && <div className="funding-progress-bar"><progress max={100} value={Math.min(100, percent!)} aria-label="نسبة المحصّل من المستهدف"/>
          <strong>{ratio}</strong></div>}
      </div>
    </Section>;
    const overview = <Section title="ملخص المشروع">
      <Facts values={[
        ["مسؤول المشروع", project.lead?.name], ["الإدارة", project.department.name],
        ["من", day(project.startDate ?? undefined)], ["إلى", day(project.endDate ?? undefined)],
      ]}/>
      {data.pledges && <Facts values={[
        ["التعهدات للمشروع", egp(data.pledges.promised)], ["المحصّل من التعهدات", egp(data.pledges.collected)],
        ["المتبقي من التعهدات", egp(data.pledges.outstanding)],
      ]}/>}
      {totals && <>
        <div className="project-balances">
          {Object.entries(categories).filter(([key]) => key !== "COLLECTED").map(([key, item]) => data.canSeeMovements
            ? <Link className="project-balance" key={key} href={href("finance", key as Category)}><span>{item.label}</span><strong>{egp(totals[item.amount as keyof Balance])}</strong></Link>
            : <div className="project-balance" key={key}><span>{item.label}</span><strong>{egp(totals[item.amount as keyof Balance])}</strong></div>)}
        </div>
        <p className="subtle">متاح للصرف = التمويل المخصص للصرف − المدفوع المرحّل − الحجوزات القائمة.</p>
        <p className="subtle">{scopeLabel(data.asOf)} · تظهر حجوزات التمويل المشترك ضمن مؤشرات الصرف.</p>
      </>}
    </Section>;
    return <>
      <PageTitle title={project.name} description={project.purpose} action={<Badge value={project.draft ? "DRAFT" : project.state}/>}/>
      <div className="actions"><ListBack base="/projects" label="العودة إلى دليل المشروعات"/></div>
      {totals ? <ProjectExecution id={id} initial={project} funding={funding} overview={overview}/> : overview}
      {data.canSeeMovements && <>
        <nav className="project-tabs" aria-label="تفاصيل المشروع">
          {([["overview", "نظرة عامة"], ["finance", "التمويل"], ["expenses", "المصروفات"], ["documents", "المستندات"]] as const).map(([value, title]) =>
            <Link href={href(value)} key={value} className="secondary" aria-current={tab === value ? "page" : undefined}>{title}</Link>)}
        </nav>
        {tab === "finance" ? <ProjectMovements id={id} kind={kind} page={location.page} onPage={location.onPage}/>
          : tab === "expenses" || tab === "documents" ? <ProjectRecords id={id} documents={tab === "documents"} page={location.page} onPage={location.onPage}/>
          : <Section title="ما يحتاج إلى إجراء">
            <DataTable headers={["الطلب", "الخطوة التالية"]} empty="لا توجد طلبات تنتظر الاعتماد في هذا المشروع."
              rows={data.pending.map(row => [
                <RecordLink href={`/expenses/${row.id}`}>{row.purpose}</RecordLink>,
                row.approvers.length ? "ينتظر اعتماد " + row.approvers.map(person => person.name).join(" أو ") : "يلزم تعيين معتمد نشط",
              ])}/>
            {data.states.length > 0 && <Facts values={data.states.map(row => [labels[row.status], integer(row.count)])}/>}
          </Section>}
      </>}
    </>;
  }}</Result>;
}

function ProjectMovements({ id, kind, page, onPage }: { id: string; kind: Category; page: number; onPage: (page: number) => void }) {
  const rows = useData<PageData<Movement> & { totals: Balance; collected: string; asOf: string }>(`/project-directory/${id}/movements?kind=${kind}&page=${page}`);
  return <Section title={categories[kind].label}><Result result={rows}>{data => <>
    <Facts values={[["إجمالي كل الحركات", egp(kind === "COLLECTED" ? data.collected : data.totals[categories[kind].amount as keyof Balance])]]}/>
    <p className="subtle">{scopeLabel(data.asOf)}</p>
    <ResultCount count={data.count} visible={data.items.length}/>
    <DataTable headers={["التاريخ", "الحركة", "المصدر", "المبلغ", "السجل"]} rows={data.items.map(row => [
      day(row.date), kind === "COLLECTED" ? categories.COLLECTED.label : categories[row.kind].label, row.fund, egp(row.amount),
      row.receiptId ? <RecordLink href={`/receipts/${row.receiptId}`}>إيصال {ltr("R-" + row.number)}</RecordLink>
        : row.expenseId ? <RecordLink href={`/expenses/${row.expenseId}${row.paymentId ? "#payment-" + row.paymentId : ""}`}>{row.purpose}</RecordLink>
          : "تحصيل مؤكد للصندوق المخصص",
    ])}/>
    <Pagination data={data} onPage={onPage}/>
  </>}</Result></Section>;
}

function ProjectRecords({ id, documents, page, onPage }: { id: string; documents: boolean; page: number; onPage: (page: number) => void }) {
  const path = `/project-directory/${id}/records?page=${page}`;
  const expenses = useData<PageData<Records>>(documents ? null : path);
  const files = useData<PageData<Evidence>>(documents ? path + "&documents=1" : null);
  return documents ? <Section title="مستندات المشروع"><Result result={files}>{data => <>
    <ResultCount count={data.count} visible={data.items.length}/>
    <DataTable headers={["المستند", "السجل", "تاريخ الإرفاق"]} rows={data.items.map(row => [
      <a href={`/api/v1/attachments/${row.id}`}>{row.filename}</a>, labels[row.kind], day(row.createdAt),
    ])}/>
    <Pagination data={data} onPage={onPage}/>
  </>}</Result></Section> : <Section title="طلبات الصرف"><Result result={expenses}>{data => <>
    <ResultCount count={data.count} visible={data.items.length}/>
    <DataTable headers={["الطلب", "المبلغ", "الحالة"]} rows={data.items.map(row => [
      <RecordLink href={`/expenses/${row.id}`}>{row.purpose}</RecordLink>, egp(row.amount), <Badge value={row.status}/>,
    ])}/>
    <Pagination data={data} onPage={onPage}/>
  </>}</Result></Section>;
}
