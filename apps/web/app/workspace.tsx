"use client";

import Link from "next/link";
import { ArrowLeft, Banknote, BookOpen, Building2, CalendarDays, ClipboardCheck, FileText, HandHeart, House, Landmark, LogOut, Menu, Repeat2, ReceiptText, Shield, Users, Wallet, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { Brand } from "./brand";
import { CaseDetail, CaseList, CaseNew, CaseReferralDetail, CaseReferrals } from "./cases";
import { ProjectForm } from "./project-progress";
import { ServiceCatalog } from "./service-catalog";
import { BeneficiaryReport } from "./case-reports";
import { OrganizationTree } from "./organization-tree";
import { Login } from "./login";
import { ApiError, readsFinance, roles, useApi, useData, type PageData, type Role, type Treasury } from "./api";
import { Alert, Badge, DataTable, Facts, Loading, PageTitle, RecordLink, Result, Section, day, egp, integer, labels, ltr, today, useAction } from "./components";
import { AuditTrail, Chart, FinanceReport, FinanceSettings, FundReport, JournalDetail, JournalList, Periods, Reconcile, StatementDetail, TransferForm } from "./finance";
import { DonorDetail, FundraisingRegister, ReceiptDetail, ReceiptForm, ReceiptList } from "./fundraising";
import { ProjectDetail, ProjectDirectory } from "./projects";
import { PrintDocument } from "./print-document";
import { ExpenseDetail, ExpenseForm, ExpenseList } from "./operations";
import { Admin, EmployeeDetail, EmployeeForm, EmployeeList, LeaveDetail, LeaveForm, LeaveList } from "./staff";

type Item = { href: string; label: string; icon: LucideIcon };
type Group = { label: string; items: Item[] };
const item = (href: string, label: string, icon: LucideIcon): Item => ({ href, label, icon });
const beneficiaryReport = item("/case-reports", "تقرير المستفيدين", FileText);
const communityReport = item("/community-estimates", "التقديرات المجتمعية", Building2);
const organization = item("/organization-tree", "الهيكل التنظيمي", Building2);
const caseReferrals = item("/case-referrals", "إحالات المشروعات", ClipboardCheck);
const personal = { label: "الخدمة الذاتية", items: [
  item("/leave", "طلبات الإجازة", CalendarDays), item("/leave/inbox", "إجازات تنتظر مراجعتي", ClipboardCheck),
] };
const financeNav = [
  item("/reports", "الأرصدة والتقارير", Wallet), item("/journals", "دفتر اليومية", BookOpen),
  item("/reconciliation", "التسوية البنكية", Landmark), item("/periods", "الفترات المالية", CalendarDays),
  item("/treasuries", "الخزائن والحسابات البنكية", Banknote), item("/funds", "الصناديق والقيود", Wallet),
  item("/accounts", "دليل الحسابات", BookOpen), item("/audit", "السجل المالي", Shield),
];
function navigation(role: Role): Group[] {
  const finance = readsFinance(role);
  if (finance) return [
    { label: "العمل اليومي", items: [
      ...(role === "AUDITOR" ? [] : [item("/receipts/inbox", "تحصيلات تنتظر التأكيد", ClipboardCheck)]),
      ...(role === "FINANCE_LEAD" ? [item("/expenses/inbox", "طلبات تنتظر اعتمادي", ClipboardCheck)] : []),
      item("/receipts", "التحصيلات", ReceiptText), item("/expenses", "طلبات الصرف", FileText),
      item("/projects", "المشروعات", Building2), item("/donors", "المتبرعون", Users),
    ] },
    { label: "المحاسبة", items: [
      ...financeNav.slice(0, 3),
      ...(role === "AUDITOR" ? [] : [item("/transfers", "تحويل بين الخزائن", Banknote)]),
      ...financeNav.slice(3),
    ] },
    ...(role === "AUDITOR" ? [] : [personal]),
  ];
  switch (role) {
    case "FUNDRAISER": return [{ label: "تنمية الموارد", items: [
      item("/receipts/new", "تسجيل تحصيل", ReceiptText), item("/receipts", "التحصيلات", FileText),
      item("/donors", "المتبرعون", Users), item("/campaigns", "الحملات", HandHeart), item("/pledges", "التعهدات", ClipboardCheck), beneficiaryReport, communityReport,
    ] }, personal];
    case "OPERATIONS": return [{ label: "العمليات", items: [
      item("/projects/new", "مشروع جديد", Building2), item("/expenses/new", "طلب صرف جديد", FileText), item("/expenses", "طلبات الصرف", ClipboardCheck), item("/projects", "المشروعات", Building2), caseReferrals, beneficiaryReport, communityReport, organization, item("/service-catalog", "دليل الخدمات", HandHeart),
    ] }, personal];
    case "PROJECT_LEAD": return [{ label: "العمليات", items: [
      item("/expenses/inbox", "طلبات تنتظر اعتمادي", ClipboardCheck), item("/expenses", "طلبات الصرف", FileText), item("/projects", "المشروعات", Building2), caseReferrals, beneficiaryReport, communityReport,
    ] }, personal];
    case "CASE_MANAGER": return [{ label: "إدارة الحالات", items: [item("/cases", "ملفات الحالات", Users), item("/cases/new", "إضافة حالة", Users), beneficiaryReport, communityReport, organization] }];
    case "HR": return [{ label: "الموارد البشرية", items: [item("/employees", "الموظفون", Users), item("/departments", "الإدارات", Building2), organization] }, personal];
    case "EMPLOYEE": return [{ label: "الخدمة الذاتية", items: [item("/leave/new", "طلب إجازة جديد", CalendarDays), item("/leave", "طلبات الإجازة", FileText), item("/employees", "ملفي الوظيفي", Users)] }];
    case "DIRECTOR": return [{ label: "التقارير", items: [item("/reports", "ملخص الأرصدة", Wallet), item("/projects", "المشروعات", Building2), beneficiaryReport, communityReport, organization] }];
    case "SYSADMIN": return [{ label: "إدارة النظام", items: [
      item("/users", "حسابات المستخدمين", Users), item("/departments", "الإدارات", Building2),
      item("/projects", "المشروعات", Building2), item("/approval-rules", "سياسة الاعتماد", Shield), organization,
    ] }];
  }
  return [];
}

type InboxRow = { id: string; number: number; amount: string; status: string; purpose?: string; donor?: { name: string } };
function InboxPreview({ role }: { role: Role }) {
  const receipt = role === "ACCOUNTANT";
  const path = receipt ? "/receipts" : "/expenses";
  const rows = useData<PageData<InboxRow>>(path + "?pending=1");
  const title = receipt ? "تحصيلات تنتظر التأكيد" : "طلبات تنتظر اعتمادي";
  return <Section title={title} action={<div className="actions">
      {rows?.data && <span className="queue-count">{integer(rows.data.count)} {receipt ? "تحصيل" : "طلب"}</span>}
      <RecordLink href={path + "/inbox"}>عرض الكل</RecordLink>
    </div>}>
    <Result result={rows}>{data => <DataTable headers={["السجل", receipt ? "المتبرع" : "الغرض", "المبلغ", "الحالة"]} rows={data.items.slice(0, 5).map(row => [
      <RecordLink href={`${path}/${row.id}${receipt ? "?from=inbox" : ""}`}>{ltr(`${receipt ? "R" : "E"}-${row.number}`)}</RecordLink>,
      receipt ? row.donor?.name ?? "فاعل خير" : row.purpose, egp(row.amount), <Badge value={row.status}/>,
    ])} empty="قائمة العمل خالية الآن."/>}</Result>
  </Section>;
}

function EmployeeQueue() {
  const rows = useData<PageData<{ id: string; number: number; status: string; nextRole: string | null }>>("/leave?mine=1");
  return <Section title="طلباتي والخطوة التالية" action={<div className="actions">
      {rows?.data && <span className="queue-count">{integer(rows.data.count)} طلب</span>}
      <RecordLink href="/leave">عرض طلبات الإجازة</RecordLink>
    </div>}>
    <Result result={rows}>{data => <DataTable headers={["الطلب", "الحالة", "الإجراء التالي", "جهة المتابعة"]} rows={data.items.slice(0, 5).map(row => [
      <RecordLink href={`/leave/${row.id}`}>{ltr(`L-${row.number}`)}</RecordLink>, <Badge value={row.status}/>,
      row.nextRole === "EMPLOYEE" ? "استكمال الطلب وإرساله" : row.nextRole === "DIRECT_MANAGER" ? "مراجعة الإجازة" : "—",
      row.nextRole ? labels[row.nextRole] : "—",
    ])} empty="يمكنك البدء من «طلب إجازة جديد»."/>}</Result>
  </Section>;
}

function BankQueue() {
  const treasuries = useData<Treasury[]>("/treasuries");
  const bank = treasuries?.data?.find(row => row.kind === "BANK" && row.active);
  const result = useData<{ unmatchedStatementTotal: string; openStatementCount: number; difference: string }>(
    bank ? "/reconciliation/" + bank.id : null,
  );
  return bank ? <Section title="فروق المطابقة" action={<RecordLink href="/reconciliation">التسوية البنكية</RecordLink>}>
    <Result result={result}>{data => <Facts values={[
      ["الحساب", bank.name], ["بنود كشف غير مطابقة", integer(data.openStatementCount)],
      ["إجمالي بنود الكشف غير المطابقة", egp(data.unmatchedStatementTotal)], ["الفرق بين الكشف والدفتر", egp(data.difference)],
    ]}/>}</Result>
  </Section> : null;
}

const caseWork = {
  RESEARCH: { label: "تحديث البحث وخطة التدخل", section: "case-research" },
  OPEN: { label: "فتح الملف بعد البحث", section: "case-status" },
  RETURNED: { label: "متابعة الإحالة المعادة", section: "case-status" },
  FOLLOWUP: { label: "متابعة مستحقة", section: "case-followups" },
  UPCOMING: { label: "متابعة قادمة", section: "case-followups" },
};

function CaseWorkQueue() {
  const { refresh } = useApi();
  const queue = useData<{ items: {
    caseId: string; code: string; action: keyof typeof caseWork; referralId?: string; dueOn?: string;
  }[] }>("/case-work-queue");
  if (queue?.error instanceof ApiError && queue.error.status === 403) {
    return <Alert error="لا توجد صلاحية لعرض مهام إدارة الحالات."/>;
  }
  if (queue?.error instanceof ApiError && queue.error.code === "NETWORK") {
    return <><Alert error="تعذّر الاتصال لتحميل مهام إدارة الحالات."/>
      <button type="button" className="secondary" onClick={refresh}>إعادة المحاولة</button></>;
  }
  return <Result result={queue}>{data => data.items.length ? <DataTable headers={["الإجراء", "ملف الحالة", "موعد المتابعة"]}
    rows={data.items.map(task => {
      const { label, section } = caseWork[task.action];
      const anchor = task.referralId ? "referral-" + task.referralId : section;
      return [<RecordLink href={`/cases/${task.caseId}#${anchor}`}>{task.action === "FOLLOWUP" && task.dueOn && task.dueOn < today() ? "متابعة متأخرة" : label}</RecordLink>, ltr(task.code), day(task.dueOn)];
    })}/> : <p className="subtle">لا توجد إجراءات مطلوبة منك حاليًا</p>}</Result>;
}

function Home() {
  const { session } = useApi();
  const user = session!.user;
  const group = navigation(user.role)[0];
  const approvalInbox = ["FINANCE_LEAD", "PROJECT_LEAD"].includes(user.role);
  const returns = user.role === "OPERATIONS" || user.role === "FUNDRAISER";
  const dashboard = useData<{
    projectCounts: { state: string; count: number }[]; awaitingApproval: number; returned: number; totals?: { collected: string; available: string };
  }>(user.role === "CASE_MANAGER" ? null : "/workspace-summary");
  const directReports = useData<PageData<{ id: string }>>(user.role === "HR" ? "/leave?pending=1" : null);
  return <>
    <PageTitle title={`مرحباً، ${user.name}`} description={roles[user.role]}/>
    <Section title="محتاج إجراء مني">
      {user.role === "CASE_MANAGER" ? <CaseWorkQueue/> : <Result result={dashboard}>{data => <>
        {user.role === "ACCOUNTANT" && <RecordLink href="/receipts/inbox">مراجعة التحصيلات وتأكيدها</RecordLink>}
        {approvalInbox && <RecordLink href="/expenses/inbox">{integer(data.awaitingApproval)} طلبات تنتظر اعتمادي</RecordLink>}
        {user.role === "PROJECT_LEAD" && <RecordLink href={`/projects?leadId=${user.id}`}>تحديث مشروعاتي</RecordLink>}
        {returns && <RecordLink href={(user.role === "OPERATIONS" ? "/expenses" : "/receipts") + "?status=RETURNED"}>{integer(data.returned)} سجلات أُعيدت لاستكمالها</RecordLink>}
        {user.role === "EMPLOYEE" && <RecordLink href="/leave">متابعة طلباتي واستكمال المعاد منها</RecordLink>}
        {user.role === "HR" && <RecordLink href="/leave/inbox">{integer(directReports?.data?.count ?? 0)} طلبات إجازة بانتظار المراجعة</RecordLink>}
        {user.role === "AUDITOR" && <RecordLink href="/audit">مراجعة السجل المالي والمستندات</RecordLink>}
        {user.role === "DIRECTOR" && <RecordLink href="/projects">متابعة المشروعات والتمويل</RecordLink>}
        {user.role === "SYSADMIN" && <RecordLink href="/approval-rules">مراجعة تعيينات الاعتماد</RecordLink>}
      </>}</Result>}
    </Section>
    {(user.role === "ACCOUNTANT" || approvalInbox) && <InboxPreview role={user.role}/>}
    {user.role === "ACCOUNTANT" && <BankQueue/>}
    {user.role === "EMPLOYEE" && <EmployeeQueue/>}
    {!!dashboard?.data?.projectCounts.length && <Section title="حالة المشروعات" action={<RecordLink href="/projects">دليل المشروعات</RecordLink>}>
      <Facts values={[
        ...dashboard.data.projectCounts.map(({ state, count }): [string, string] => [labels[state], integer(count)]),
        ...(dashboard.data.totals ? [["المحصّل المؤكد للمشروعات", egp(dashboard.data.totals.collected)],
          ["متاح للصرف على المشروعات", egp(dashboard.data.totals.available)]] as [string, string][] : []),
      ]}/>
    </Section>}
    {["DIRECTOR", "AUDITOR"].includes(user.role) && <FinanceReport compact/>}
    <Section title="عمليات متكررة"><ul className="work-list">{group.items.map(({ href, label, icon: Icon }) =>
      <li key={href}><Link href={href}><span className="work-icon"><Icon size={18} aria-hidden="true"/></span><strong>{label}</strong><ArrowLeft size={18} aria-hidden="true"/></Link></li>,
    )}</ul></Section>
  </>;
}

function Screen({ segments, role }: { segments: string[]; role: Role }) {
  const [path, id, action, extra] = segments;
  if (!path) return <Home/>;
  if (path === "project-settings" && !id && role === "SYSADMIN") return <Admin tab="projects"/>;
  const permissions = new Set(navigation(role).flatMap(group => group.items.map(entry => entry.href)));
  if (!extra && (permissions.has("/" + path) || permissions.has("/" + path + "/" + id))) {
    if (path === "cases" && !action) return id === "new" ? <CaseNew/> : id ? <CaseDetail id={id}/> : <CaseList/>;
    if (path === "case-referrals" && !action) return id ? <CaseReferralDetail id={id}/> : <CaseReferrals/>;
    if (path === "service-catalog" && !id) return <ServiceCatalog/>;
    if (path === "case-reports" && !id) return <BeneficiaryReport/>;
    if (path === "community-estimates" && !id) return <BeneficiaryReport community/>;
    if (path === "organization-tree" && !id) return <OrganizationTree/>;
    if (path === "receipts") {
      if (!id || id === "inbox") return <ReceiptList key={id ?? "all"} pending={id === "inbox"}/>;
      if (id === "new" || action === "edit") return role === "FUNDRAISER" ? <ReceiptForm id={id === "new" ? undefined : id}/> : <Denied/>;
      return <ReceiptDetail id={id}/>;
    }
    if (path === "expenses") {
      if (!id || id === "inbox") return <ExpenseList key={id ?? "all"} pending={id === "inbox"}/>;
      if (id === "new" || action === "edit") return role === "OPERATIONS" ? <ExpenseForm id={id === "new" ? undefined : id}/> : <Denied/>;
      return <ExpenseDetail id={id}/>;
    }
    if (path === "leave") {
      if (!id || id === "inbox") return <LeaveList key={id ?? "all"} pending={id === "inbox"}/>;
      if (id === "new" || action === "edit") return <LeaveForm id={id === "new" ? undefined : id}/>;
      return <LeaveDetail id={id}/>;
    }
    if (path === "employees") {
      if (!id) return <EmployeeList/>;
      if (id === "new" || action === "edit") return role === "HR" ? <EmployeeForm id={id === "new" ? undefined : id}/> : <Denied/>;
      return <EmployeeDetail id={id}/>;
    }
    if (path === "donors" && id) return <DonorDetail id={id}/>;
    if (path === "donors" || path === "campaigns" || path === "pledges") return <FundraisingRegister key={path} tab={path}/>;
    if (path === "projects") return id === "new" ? role === "OPERATIONS" ? <ProjectForm/> : <Denied/> : id ? <ProjectDetail id={id}/> : <ProjectDirectory/>;
    if (path === "users" || path === "departments" || path === "approval-rules") return <Admin key={path} tab={path}/>;
    if (path === "reports") return id === "funds" && action && readsFinance(role) ? <FundReport id={action}/> : id ? <Denied/> : <FinanceReport/>;
    if (path === "journals") return id ? <JournalDetail id={id}/> : <JournalList/>;
    if (path === "transfers") return <TransferForm/>;
    if (path === "reconciliation") return id === "statement" && action ? <StatementDetail id={action}/> : <Reconcile/>;
    if (path === "periods") return <Periods/>;
    if (path === "accounts") return <Chart/>;
    if (path === "audit") return <AuditTrail/>;
    if (path === "treasuries" || path === "funds") return <FinanceSettings key={path} tab={path}/>;
  }
  return <Denied/>;
}
function Denied() {
  return <><PageTitle title="الصفحة غير متاحة"/><Link href="/" className="secondary">العودة إلى مساحة العمل</Link></>;
}

function Shell({ segments }: { segments: string[] }) {
  const { session, loading, request } = useApi();
  const [expanded, setExpanded] = useState(false);
  const logout = useAction();
  if (loading) return <main className="initial"><Brand/><Loading/></main>;
  if (!session) return <Login/>;
  if (segments.length === 3 && segments[0] === "receipts" && segments[2] === "print") return <PrintDocument receiptId={segments[1]}/>;
  if (segments.length === 5 && segments[0] === "expenses" && segments[2] === "payments" && segments[4] === "print") {
    return <PrintDocument expenseId={segments[1]} paymentId={segments[3]}/>;
  }
  const endSession = () => { void logout.run(async () => {
    await request("/auth/logout", { method: "POST" });
    window.location.replace("/");
  }); };
  const href = "/" + segments.join("/");
  return <div className="workspace">
    <a className="skip-link" href="#main">انتقل إلى المحتوى</a>
    <aside className={`sidebar ${expanded ? "expanded" : ""}`}>
      <Link href="/" className="sidebar-brand" onClick={() => setExpanded(false)}><Brand/></Link>
      <button type="button" className="mobile-menu" aria-expanded={expanded} aria-controls="main-navigation" aria-label="القائمة" onClick={() => setExpanded(value => !value)}><Menu aria-hidden="true"/></button>
      <nav id="main-navigation" aria-label="مساحة العمل">
        <Link href="/" onClick={() => setExpanded(false)} aria-current={href === "/" ? "page" : undefined}><House size={18} aria-hidden="true"/>مساحة العمل</Link>
        {navigation(session.user.role).map(group => <div className="nav-group" key={group.label}><p>{group.label}</p>
          {group.items.map(({ href: target, label, icon: Icon }) => <Link key={target} href={target}
            aria-current={href === target ? "page" : undefined} onClick={() => setExpanded(false)}><Icon size={18} aria-hidden="true"/>{label}</Link>)}</div>)}
      </nav>
    </aside>
    <div className="work-area">
      <header className="topbar">
        <div className="identity"><span className="avatar" aria-hidden="true">{session.user.name.slice(0, 1)}</span>
          <div><strong>{session.user.name}</strong><span>{roles[session.user.role]}</span></div></div>
        <div className="top-actions">{session.demo && <span className="demo">بيئة الديمو · السجلات خيالية</span>}
          {session.quickLogin && <button type="button" className="secondary" disabled={logout.busy}
            onClick={endSession}><Repeat2 size={16} aria-hidden="true"/> تبديل الحساب</button>}
          <button type="button" className="secondary" disabled={logout.busy} onClick={endSession}><LogOut size={16} aria-hidden="true"/> خروج</button>
        </div>
      </header>
      <main id="main" className="content"><Alert error={logout.error}/><Screen segments={segments} role={session.user.role}/></main>
    </div>
  </div>;
}

export function Workspace({ segments }: { segments: string[] }) {
  return <Shell segments={segments}/>;
}
