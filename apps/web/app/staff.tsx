"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { roles, useApi, useData, type Named, type PageData, type Tracked, type User } from "./api";
import { ActionDialog, Alert, Attachments, Badge, DataTable, Facts, Field, ListBack, ListControls, PageTitle, Pagination, RecordLink, Result, ResultCount, Section, Timeline, day, labels, ltr, numeric, today, useAction, useListLocation } from "./components";

type Employee = Tracked & {
  number: number; name: string; title: string; active: boolean; hiredAt?: string; departmentId: string; department: Named;
  userId?: string; managerId?: string; manager?: Named; email?: string; phone?: string;
};
type Leave = Tracked & {
  number: number; start: string; end: string; reason: string; status: string; nextRole?: string;
  employee: Employee & { manager?: Named }; canReview: boolean;
};
type Project = Named & { purpose: string; departmentId: string; department: Named };
type Rule = { id: string; active: boolean; limit: string; user: Named; project?: Named; department?: Named };

export function EmployeeList() {
  const { session } = useApi();
  const location = useListLocation();
  const search = location.params.get("search") ?? "";
  const departmentId = location.params.get("departmentId") ?? "";
  const managerId = location.params.get("managerId") ?? "";
  const active = location.params.get("active") ?? "";
  const rows = useData<PageData<Employee> & { departments: Named[]; managers: Named[] }>("/employees?" + new URLSearchParams({
    page: String(location.page), search: numeric(search), ...(departmentId && { departmentId }), ...(managerId && { managerId }), ...(active && { active }),
  }));
  return <><PageTitle title="الموظفون" action={session?.user.role === "HR" && <Link className="primary" href="/employees/new">إضافة موظف</Link>}/>
    <Section title="دليل الموظفين"><ListControls key={search} search={search} setSearch={value => location.update({ search: value })} placeholder="اسم الموظف أو الكود"
      onClear={search || departmentId || managerId || active ? location.clear : undefined}
      filters={<>
        <Field label="الإدارة"><select value={departmentId} onChange={event => location.update({ departmentId: event.target.value })}>
          <option value="">جميع الإدارات</option>{rows?.data?.departments.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select></Field>
        <Field label="المدير المباشر"><select value={managerId} onChange={event => location.update({ managerId: event.target.value })}>
          <option value="">جميع المديرين</option>{rows?.data?.managers.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select></Field>
        <Field label="الحالة"><select value={active} onChange={event => location.update({ active: event.target.value })}>
          <option value="">جميع الحالات</option><option value="yes">نشط</option><option value="no">غير نشط</option>
        </select></Field>
      </>}/>
      <Result result={rows}>{data => <><ResultCount count={data.count} visible={data.items.length}/>
        <DataTable headers={["الاسم", "الكود", "الوظيفة", "الإدارة", "المدير المباشر", "الحالة"]} rows={data.items.map(row => [
          <RecordLink href={location.record(row.id)}>{row.name}</RecordLink>, ltr(`EMP-${row.number}`), row.title, row.department.name,
          row.manager?.name ?? "—", row.active ? "نشط" : "غير نشط",
        ])}/><Pagination data={data} onPage={location.onPage}/></>}</Result>
    </Section></>;
}

export function EmployeeDetail({ id }: { id: string }) {
  const { session } = useApi();
  const result = useData<Employee>("/employees/" + id);
  return <Result result={result}>{row => <>
    <PageTitle title={row.name} description={row.title} action={session?.user.role === "HR" && <Link className="primary" href={`/employees/${id}/edit`}>تعديل بيانات الموظف</Link>}/>
    <div className="actions"><ListBack base="/employees" label="العودة إلى دليل الموظفين"/></div>
    <Section title="بيانات الموظف"><Facts values={[
      ["رقم الموظف", ltr(`EMP-${row.number}`)], ["تاريخ الالتحاق", row.hiredAt && day(row.hiredAt)], ["الإدارة", row.department.name], ["المدير المباشر", row.manager?.name],
      ["الحالة", row.active ? "نشط" : "غير نشط"], ["ارتباط حساب", row.userId ? "مرتبط" : "دون حساب"],
      ["البريد الداخلي", row.email && ltr(row.email)], ["الهاتف", row.phone && ltr(row.phone)],
    ]}/></Section>
    {(session?.user.role === "HR" || row.userId === session?.user.id) && <>
      <Attachments record={row} path="employees" canUpload={session?.user.role === "HR"}/><Timeline events={row.events}/>
    </>}
  </>}</Result>;
}

export function EmployeeForm({ id }: { id?: string }) {
  const row = useData<Employee>(id ? "/employees/" + id : null);
  return id ? <Result result={row}>{data => <EmployeeEditor row={data}/>}</Result> : <EmployeeEditor/>;
}
function EmployeeEditor({ row }: { row?: Employee }) {
  const router = useRouter();
  const { request } = useApi();
  const departments = useData<Named[]>("/departments");
  const users = useData<User[]>("/users");
  const [search, setSearch] = useState("");
  const managers = useData<PageData<Employee>>("/employees?" + new URLSearchParams({ search }));
  const action = useAction();
  return <><PageTitle title={row ? "تعديل بيانات الموظف" : "إضافة موظف"}/>
    <Section title="بيانات الموظف"><Alert error={action.error ?? departments?.error ?? users?.error ?? managers?.error}/>
      <form className="stack" onSubmit={event => {
        event.preventDefault();
        const form = Object.fromEntries(new FormData(event.currentTarget));
        void action.run(async () => {
          const created = await request<{ id: string }>(row ? "/employees/" + row.id : "/employees", {
            method: row ? "PATCH" : "POST", body: {
              ...form, email: form.email || null, phone: form.phone || null, managerId: form.managerId || null, userId: form.userId || null,
              active: form.active === "yes",
            },
          });
          router.push("/employees/" + created.id);
        });
      }}>
        <div className="form-grid">
          <Field label="الاسم" name="name" error={action.error}><input name="name" defaultValue={row?.name} required maxLength={160}/></Field>
          <Field label="الوظيفة" name="title" error={action.error}><input name="title" defaultValue={row?.title} required maxLength={160}/></Field>
          <Field label="الإدارة" name="departmentId" error={action.error}><select name="departmentId" defaultValue={row?.departmentId ?? ""} required>
            <option value="">اختر إدارة</option>{departments?.data?.filter(item => item.active || item.id === row?.departmentId).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select></Field>
          <Field label="بحث عن مدير"><input value={search} onChange={event => setSearch(event.target.value)} type="search"/></Field>
          <Field label="المدير المباشر" name="managerId" error={action.error}><select name="managerId" defaultValue={row?.managerId ?? ""}>
            <option value="">دون مدير</option>
            {row?.managerId && !managers?.data?.items.some(item => item.id === row.managerId) && <option value={row.managerId}>{row.manager?.name}</option>}
            {managers?.data?.items.filter(item => item.id !== row?.id && (item.active || item.id === row?.managerId)).map(item => <option value={item.id} key={item.id}>{item.name}</option>)}
          </select></Field>
          <Field label="حساب المستخدم" name="userId" error={action.error}><select name="userId" defaultValue={row?.userId ?? ""}>
            <option value="">دون حساب دخول</option>
            {row?.userId && !users?.data?.some(user => user.id === row.userId) && <option value={row.userId}>الحساب الحالي</option>}
            {users?.data?.map(user => <option key={user.id} value={user.id}>{user.name} · {user.username}</option>)}
          </select></Field>
          <Field label="البريد الداخلي" name="email" error={action.error}><input name="email" type="email" dir="ltr" defaultValue={row?.email}/></Field>
          <Field label="الهاتف" name="phone" error={action.error}><input name="phone" type="tel" dir="ltr" defaultValue={row?.phone}/></Field>
          <Field label="الحالة"><select name="active" defaultValue={row?.active === false ? "no" : "yes"}><option value="yes">نشط</option><option value="no">غير نشط</option></select></Field>
        </div>
        <div className="actions"><button type="submit" className="primary" disabled={action.busy || !departments?.data || !users?.data}>حفظ الموظف</button>
          <Link className="secondary" href="/employees">رجوع</Link></div>
      </form>
    </Section></>;
}

export function LeaveList({ pending = false }: { pending?: boolean }) {
  const location = useListLocation();
  const search = location.params.get("search") ?? "";
  const status = location.params.get("status") ?? "";
  const rows = useData<PageData<Leave>>("/leave?" + new URLSearchParams({ page: String(location.page), search, status, ...(pending ? { pending: "1" } : {}) }));
  return <><PageTitle title={pending ? "إجازات تنتظر مراجعتي" : "طلبات الإجازة"} action={!pending && <Link className="primary" href="/leave/new">طلب إجازة جديد</Link>}/>
    <Section title="سجل الإجازات"><ListControls search={search} key={search} setSearch={value => location.update({ search: value })} status={status}
      setStatus={pending ? undefined : value => location.update({ status: value })} onClear={search || status ? location.clear : undefined} statuses={["DRAFT", "SUBMITTED", "RETURNED", "APPROVED", "REJECTED", "CANCELLED"]}/>
      <Result result={rows}>{data => <><DataTable headers={["الطلب", "الموظف", "من تاريخ", "إلى تاريخ", "الحالة"]} rows={data.items.map(row => [
        <RecordLink href={location.record(row.id)}>{ltr(`L-${row.number}`)}</RecordLink>, row.employee.name, day(row.start), day(row.end), <Badge value={row.status}/>,
      ])}/><Pagination data={data} onPage={location.onPage}/></>}</Result>
    </Section></>;
}

export function LeaveForm({ id }: { id?: string }) {
  const row = useData<Leave>(id ? "/leave/" + id : null);
  return id ? <Result result={row}>{data => <LeaveEditor row={data}/>}</Result> : <LeaveEditor/>;
}
function LeaveEditor({ row }: { row?: Leave }) {
  const router = useRouter();
  const { request } = useApi();
  const action = useAction();
  return <><PageTitle title={row ? "تعديل طلب الإجازة" : "طلب إجازة جديد"}/>
    <Section title="بيانات الإجازة"><Alert error={action.error}/>
      <form className="stack" onSubmit={event => {
        event.preventDefault();
        const body = Object.fromEntries(new FormData(event.currentTarget));
        void action.run(async () => {
          const saved = await request<{ id: string }>(row ? "/leave/" + row.id : "/leave", { method: row ? "PATCH" : "POST", body });
          router.push("/leave/" + saved.id);
        });
      }}>
        <div className="form-grid">
          <Field label="بداية الإجازة" name="start" error={action.error}><input name="start" type="date" defaultValue={row?.start.slice(0, 10) ?? today()} required/></Field>
          <Field label="نهاية الإجازة" name="end" error={action.error}><input name="end" type="date" defaultValue={row?.end.slice(0, 10) ?? today()} required/></Field>
        </div>
        <Field label="سبب الطلب" name="reason" error={action.error}><textarea name="reason" defaultValue={row?.reason} required maxLength={1500}/></Field>
        <div className="actions"><button type="submit" className="primary" disabled={action.busy}>حفظ طلب الإجازة</button><Link className="secondary" href="/leave">رجوع</Link></div>
      </form>
    </Section></>;
}

export function LeaveDetail({ id }: { id: string }) {
  const fromInbox = useListLocation().params.get("fromInbox") === "1";
  const { session, request, refresh } = useApi();
  const result = useData<Leave>("/leave/" + id);
  const transition = (kind: string, reason = false) => async (form: FormData) => {
    await request(`/leave/${id}/review`, { method: "POST", body: { action: kind, reason: reason ? form.get("reason") : undefined } });
    refresh();
  };
  const reason = (error?: Error) => <Field label="السبب" name="reason" error={error}><textarea name="reason" required maxLength={1500}/></Field>;
  return <Result result={result}>{row => {
    const own = row.employee.userId === session?.user.id;
    const editable = own && ["DRAFT", "RETURNED"].includes(row.status);
    return <><PageTitle title={`طلب إجازة L-${row.number}`} description={row.employee.name} action={<Badge value={row.status}/>}/>
      <div className="actions"><ListBack base={fromInbox ? "/leave/inbox" : "/leave"} label="العودة إلى طلبات الإجازة"/></div>
      <Section title="بيانات الإجازة"><Facts values={[
        ["البداية", day(row.start)], ["النهاية", day(row.end)], ["سبب الإجازة", row.reason],
        ["المدير المباشر", row.employee.manager?.name], ["الخطوة التالية", row.nextRole && labels[row.nextRole]],
      ]}/>
        <div className="actions">
          {editable && <><Link href={`/leave/${id}/edit`} className="primary">تعديل الطلب</Link>
            <ActionDialog title="إرسال للمدير" onSubmit={transition("SUBMIT")}>{() => <p>سيُعرض الطلب على المدير المباشر للمراجعة.</p>}</ActionDialog></>}
          {own && ["DRAFT", "RETURNED", "SUBMITTED"].includes(row.status) &&
            <ActionDialog title="إلغاء الإجازة" destructive onSubmit={transition("CANCEL", true)}>{reason}</ActionDialog>}
          {row.canReview && row.status === "SUBMITTED" && <>
            <ActionDialog title="اعتماد الإجازة" onSubmit={transition("APPROVE")}>{() => <p>اعتماد الإجازة من {day(row.start)} إلى {day(row.end)}.</p>}</ActionDialog>
            <ActionDialog title="إعادة الإجازة" onSubmit={transition("RETURN", true)}>{reason}</ActionDialog>
            <ActionDialog title="رفض الإجازة" destructive onSubmit={transition("REJECT", true)}>{reason}</ActionDialog>
          </>}
        </div>
      </Section>
      <Attachments record={row} path="leave" canUpload={editable}/><Timeline events={row.events}/>
    </>;
  }}</Result>;
}

export function Admin({ tab }: { tab: "users" | "departments" | "projects" | "approval-rules" }) {
  const { session, request, refresh } = useApi();
  const admin = session?.user.role === "SYSADMIN";
  const users = useData<User[]>(admin ? "/users" : null);
  const departments = useData<Named[]>(admin || tab === "departments" ? "/departments" : null);
  const projects = useData<Project[]>(tab === "projects" || admin ? "/projects" : null);
  const rules = useData<Rule[]>(tab === "approval-rules" ? "/approval-rules" : null);
  const post = async (path: string, body: unknown, method: "POST" | "PATCH" = "POST") => {
    await request(path, { method, body }); refresh();
  };
  const editOrganization = (row?: Project | Named) => <ActionDialog title={row ? "تعديل البيانات" : tab === "projects" ? "إضافة مشروع" : "إضافة إدارة"}
    onSubmit={form => post("/" + tab + (row ? "/" + row.id : ""), { ...Object.fromEntries(form), active: form.get("active") === "yes" }, row ? "PATCH" : "POST")}>{error => <>
    <Field label="الاسم" name="name" error={error}><input name="name" required maxLength={160} defaultValue={row?.name}/></Field>
    {tab === "projects" && <>
      <Field label="غرض المشروع" name="purpose" error={error}><textarea name="purpose" required maxLength={1500} defaultValue={(row as Project | undefined)?.purpose}/></Field>
      {!row && <Field label="الإدارة" name="departmentId" error={error}><select name="departmentId" required defaultValue=""><option value="">اختر الإدارة</option>
        {departments?.data?.map(dept => <option key={dept.id} value={dept.id}>{dept.name}</option>)}</select></Field>}
    </>}
    <Field label="الحالة"><select name="active" defaultValue={row?.active === false ? "no" : "yes"}><option value="yes">نشط</option><option value="no">غير نشط</option></select></Field>
  </>}</ActionDialog>;
  const title = { users: "حسابات المستخدمين", departments: "الإدارات", projects: "المشاريع", "approval-rules": "سياسة الاعتماد" }[tab];

  return <><PageTitle title={title} action={admin && (tab === "projects" || tab === "departments") && editOrganization()}/>
    {tab === "users" && <Section title="حسابات الموظفين" action={<ActionDialog title="إضافة حساب" onSubmit={form => post("/users", Object.fromEntries(form))}>{error => <>
      <Field label="الاسم" error={error} name="name"><input name="name" required maxLength={160}/></Field>
      <Field label="اسم المستخدم" error={error} name="username"><input name="username" dir="ltr" required minLength={3} maxLength={64}/></Field>
      <Field label="الدور"><select name="role">{Object.entries(roles).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
      <Field label="كلمة المرور الأولية" error={error} name="password"><input name="password" type="password" dir="ltr" autoComplete="new-password" required minLength={14} maxLength={128}/></Field>
    </>}</ActionDialog>}><Result result={users}>{data => <DataTable headers={["الاسم", "المستخدم", "الدور", "الحالة", "الإجراء"]} rows={data.map(user => [
      user.name, ltr(user.username), roles[user.role], user.active ? "نشط" : "معطل",
      <ActionDialog title="إدارة الحساب" onSubmit={form => post("/users/" + user.id, {
        active: form.get("active") === "yes", password: form.get("password") || undefined,
      }, "PATCH")}>{error => <>
        <Field label="حالة الحساب"><select name="active" defaultValue={user.active ? "yes" : "no"}><option value="yes">نشط</option><option value="no">معطّل</option></select></Field>
        {!user.username.endsWith(".dev") && <Field label="كلمة مرور بديلة" error={error} name="password">
          <input name="password" type="password" dir="ltr" autoComplete="new-password" minLength={14} maxLength={128}/></Field>}
      </>}</ActionDialog>,
    ])}/>}</Result></Section>}
    {tab === "departments" && <Section title="دليل الإدارات"><Result result={departments}>{data => <DataTable headers={["الإدارة", "الحالة", "الإجراء"]} rows={data.map(row => [
      row.name, row.active ? "نشطة" : "غير نشطة", admin && editOrganization(row),
    ])}/>}</Result></Section>}
    {tab === "projects" && <Section title="المشاريع المتاحة"><Result result={projects}>{data => <DataTable headers={["المشروع", "الإدارة", "الغرض", "الحالة", "الإجراء"]} rows={data.map(row => [
      row.name, row.department.name, row.purpose, row.active ? "نشط" : "غير نشط", admin && <div className="actions">{editOrganization(row)}
        <ActionDialog title="إدارة عضوية المشروع" onSubmit={form => post(`/projects/${row.id}/membership`, { userId: form.get("userId"), enabled: form.get("enabled") === "yes" })}>{error => <>
          <Field label="حساب المستخدم" name="userId" error={error}><select name="userId" required defaultValue=""><option value="">اختر الحساب</option>
            {users?.data?.map(user => <option key={user.id} value={user.id}>{user.name} · {user.username}</option>)}</select></Field>
          <Field label="العضوية"><select name="enabled"><option value="yes">منح العضوية</option><option value="no">إزالة العضوية</option></select></Field>
        </>}</ActionDialog></div>,
    ])}/>}</Result></Section>}
    {tab === "approval-rules" && <Section title="تعيينات المعتمدين" action={<ActionDialog title="إضافة قاعدة اعتماد" onSubmit={form => post("/approval-rules", {
      userId: form.get("userId"), departmentId: form.get("departmentId") || undefined, projectId: form.get("projectId") || undefined,
      limit: numeric(String(form.get("limit"))),
    })}>{error => <>
      <Field label="المعتمد" name="userId" error={error}><select name="userId" required defaultValue=""><option value="">اختر حساب المعتمد</option>{users?.data?.filter(user =>
        user.active && ["PROJECT_LEAD", "FINANCE_LEAD"].includes(user.role)).map(user => <option key={user.id} value={user.id}>{user.name}</option>)}</select></Field>
      <Field label="المشروع" name="projectId" hint="اختر مشروعاً أو إدارة واحدة" error={error}><select name="projectId"><option value="">دون مشروع محدد</option>
        {projects?.data?.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}</select></Field>
      <Field label="الإدارة"><select name="departmentId"><option value="">دون إدارة محددة</option>
        {departments?.data?.map(department => <option key={department.id} value={department.id}>{department.name}</option>)}</select></Field>
      <Field label="الحد بالجنيه" name="limit" error={error}><input name="limit" dir="ltr" inputMode="decimal" required/></Field>
    </>}</ActionDialog>}><Result result={rules}>{data => <DataTable headers={["المعتمد", "النطاق", "الحد بالجنيه", "الحالة", "الإجراء"]} rows={data.map(rule => [
      rule.user.name, rule.project?.name ?? rule.department?.name, ltr(rule.limit), rule.active ? "نشطة" : "معطلة",
      <ActionDialog title="تعديل قاعدة الاعتماد" onSubmit={form => post("/approval-rules/" + rule.id, { limit: numeric(String(form.get("limit"))), active: form.get("active") === "yes" }, "PATCH")}>{error => <>
        <Field label="الحد بالجنيه" name="limit" error={error}><input name="limit" dir="ltr" inputMode="decimal" defaultValue={rule.limit} required/></Field>
        <Field label="الحالة"><select name="active" defaultValue={rule.active ? "yes" : "no"}><option value="yes">نشطة</option><option value="no">معطلة</option></select></Field>
      </>}</ActionDialog>,
    ])}/>}</Result></Section>}
  </>;
}
