"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Banknote, BookOpen, Building2, CalendarDays, ClipboardCheck, FileText, HandHeart, House, Landmark, LogOut, Menu, ReceiptText, Shield, Users, Wallet, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { readsFinance, roles, useApi, useData, type PageData, type Role, type Session } from "./api";
import { Alert, Badge, DataTable, Loading, PageTitle, RecordLink, Result, Section, egp, ltr, useAction } from "./components";
import { AuditTrail, Chart, FinanceReport, FinanceSettings, JournalDetail, JournalList, Periods, Reconcile, StatementDetail, TransferForm } from "./finance";
import { FundraisingRegister, ReceiptDetail, ReceiptForm, ReceiptList } from "./fundraising";
import { ExpenseDetail, ExpenseForm, ExpenseList } from "./operations";
import { Admin, EmployeeDetail, EmployeeForm, EmployeeList, LeaveDetail, LeaveForm, LeaveList } from "./staff";

type Item = { href: string; label: string; icon: LucideIcon };
type Group = { label: string; items: Item[] };
const item = (href: string, label: string, icon: LucideIcon): Item => ({ href, label, icon });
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
      item("/donors", "المتبرعون", Users), item("/campaigns", "الحملات", HandHeart), item("/pledges", "التعهدات", ClipboardCheck),
    ] }, personal];
    case "OPERATIONS": return [{ label: "العمليات", items: [
      item("/expenses/new", "طلب صرف جديد", FileText), item("/expenses", "طلبات الصرف", ClipboardCheck), item("/projects", "المشاريع", Building2),
    ] }, personal];
    case "PROJECT_LEAD": return [{ label: "العمليات", items: [
      item("/expenses/inbox", "طلبات تنتظر اعتمادي", ClipboardCheck), item("/expenses", "طلبات الصرف", FileText), item("/projects", "المشاريع", Building2),
    ] }, personal];
    case "HR": return [{ label: "الموارد البشرية", items: [item("/employees", "الموظفون", Users), item("/departments", "الإدارات", Building2)] }, personal];
    case "EMPLOYEE": return [{ label: "الخدمة الذاتية", items: [item("/leave/new", "طلب إجازة جديد", CalendarDays), item("/leave", "طلبات الإجازة", FileText), item("/employees", "ملفي الوظيفي", Users)] }];
    case "DIRECTOR": return [{ label: "التقارير", items: [item("/reports", "ملخص الأرصدة", Wallet)] }];
    case "SYSADMIN": return [{ label: "إدارة النظام", items: [
      item("/users", "حسابات المستخدمين", Users), item("/departments", "الإدارات", Building2),
      item("/projects", "المشاريع", Building2), item("/approval-rules", "سياسة الاعتماد", Shield),
    ] }];
  }
  return [];
}

function Brand() {
  return <span className="brand"><span className="brand-icon"><HandHeart size={24} strokeWidth={1.7} aria-hidden="true"/></span>
    <span><strong>أمة الإحسان</strong><small>نظام العمل الداخلي</small></span></span>;
}

function Login() {
  const { request, setSession } = useApi();
  const router = useRouter();
  const action = useAction();
  return <main className="login-layout">
    <div className="login-brand"><Brand/><div><h2>أمة الإحسان</h2><p>التحصيل، الشؤون المالية، والعمليات في مساحة عمل واحدة.</p></div></div>
    <div className="login-content"><div className="login-form">
      <h1>تسجيل الدخول</h1><p className="subtle">استخدم حساب العمل المخصص لك.</p>
      <Alert error={action.error}/>
      <form className="stack" onSubmit={event => {
        event.preventDefault();
        const body = Object.fromEntries(new FormData(event.currentTarget));
        void action.run(async () => {
          const session = await request<Session>("/auth/login", { method: "POST", body });
          setSession(session);
          router.replace("/");
        });
      }}>
        <label className="field"><span>اسم المستخدم</span><input type="text" name="username" dir="ltr" autoComplete="username" required maxLength={64}/></label>
        <label className="field"><span>كلمة المرور</span><input type="password" name="password" dir="ltr" autoComplete="current-password" required maxLength={128}/></label>
        <button className="primary" type="submit" disabled={action.busy}>{action.busy ? "جارٍ تسجيل الدخول…" : "دخول"}</button>
      </form>
    </div></div>
  </main>;
}

type InboxRow = { id: string; number: number; amount: string; status: string; purpose?: string; donor?: { name: string } };
function InboxPreview({ role }: { role: Role }) {
  const receipt = role === "ACCOUNTANT";
  const path = receipt ? "/receipts" : "/expenses";
  const rows = useData<PageData<InboxRow>>(path + "?pending=1");
  const title = receipt ? "تحصيلات تنتظر التأكيد" : "طلبات تنتظر اعتمادي";
  return <Section title={title} action={<RecordLink href={path + "/inbox"}>عرض الكل</RecordLink>}>
    <Result result={rows}>{data => <DataTable headers={["السجل", receipt ? "المتبرع" : "الغرض", "المبلغ", "الحالة"]} rows={data.items.slice(0, 5).map(row => [
      <RecordLink href={`${path}/${row.id}`}>{ltr(`${receipt ? "R" : "E"}-${row.number}`)}</RecordLink>,
      receipt ? row.donor?.name ?? "فاعل خير" : row.purpose, egp(row.amount), <Badge value={row.status}/>,
    ])} empty="قائمة العمل خالية الآن."/>}</Result>
  </Section>;
}

function Home() {
  const { session } = useApi();
  const user = session!.user;
  const group = navigation(user.role)[0];
  const inbox = ["ACCOUNTANT", "FINANCE_LEAD", "PROJECT_LEAD"].includes(user.role);
  return <>
    <PageTitle title={`مرحباً، ${user.name}`} description={roles[user.role]}/>
    {inbox && <InboxPreview role={user.role}/>}
    {["DIRECTOR", "AUDITOR"].includes(user.role) && <FinanceReport compact/>}
    {user.role !== "DIRECTOR" && <Section title={group.label}><ul className="work-list">{group.items.map(({ href, label, icon: Icon }) =>
      <li key={href}><Link href={href}><span className="work-icon"><Icon size={21} aria-hidden="true"/></span><strong>{label}</strong><ArrowLeft size={18} aria-hidden="true"/></Link></li>,
    )}</ul></Section>}
  </>;
}

function Screen({ segments, role }: { segments: string[]; role: Role }) {
  const [path, id, action, extra] = segments;
  if (!path) return <Home/>;
  const permissions = new Set(navigation(role).flatMap(group => group.items.map(entry => entry.href)));
  if (!extra && (permissions.has("/" + path) || permissions.has("/" + path + "/" + id))) {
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
    if (path === "donors" || path === "campaigns" || path === "pledges") return <FundraisingRegister key={path} tab={path}/>;
    if (path === "users" || path === "departments" || path === "projects" || path === "approval-rules") return <Admin key={path} tab={path}/>;
    if (path === "reports") return <FinanceReport/>;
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
        <div className="top-actions">{session.demo && <span className="demo">بيئة تطوير · بيانات تجريبية</span>}
          <button type="button" className="secondary" disabled={logout.busy} onClick={() => { void logout.run(async () => {
            await request("/auth/logout", { method: "POST" });
            window.location.replace("/");
          }); }}><LogOut size={16} aria-hidden="true"/> خروج</button>
        </div>
      </header>
      <main id="main" className="content"><Alert error={logout.error}/><Screen segments={segments} role={session.user.role}/></main>
    </div>
  </div>;
}

export function Workspace({ segments }: { segments: string[] }) {
  return <Shell segments={segments}/>;
}
