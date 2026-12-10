"use client";

import { Eye, EyeOff, HandHeart, Landmark, LockKeyhole, LogIn, Network, UserRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useApi, useData, type DemoAccount, type Role, type Session } from "./api";
import { FoundationName, Wordmark } from "./brand";
import { Alert, useAction } from "./components";

const accountOrder: Role[] = ["SYSADMIN", "DIRECTOR", "FUNDRAISER", "HR", "ACCOUNTANT", "FINANCE_LEAD", "AUDITOR", "CASE_MANAGER", "OPERATIONS", "PROJECT_LEAD", "EMPLOYEE"];
const filters: { label: string; roles: Role[] }[] = [
  { label: "المالية والمراجعة", roles: ["ACCOUNTANT", "FINANCE_LEAD", "AUDITOR"] },
  { label: "العمليات والبرامج", roles: ["CASE_MANAGER", "OPERATIONS", "PROJECT_LEAD", "EMPLOYEE"] },
  { label: "الإدارة والموارد", roles: ["SYSADMIN", "DIRECTOR", "FUNDRAISER", "HR"] },
];

function LoginBrand() {
  return <aside className="login-brand" aria-label="مؤسسة أمة الإحسان">
    <div className="login-brand-content">
      <div className="login-wordmark"><Wordmark eager/></div>
      <div className="login-brand-intro">
        <FoundationName/>
        <p>منظومة موحدة لإدارة الموارد المالية، ومتابعة المشروعات، واعتماد طلبات الصرف والرقابة المؤسسية.</p>
      </div>
      <ul className="login-pillars">
        <li><Landmark aria-hidden="true"/>الرقابة المالية</li>
        <li><HandHeart aria-hidden="true"/>تنمية الموارد</li>
        <li><Network aria-hidden="true"/>إدارة البرامج</li>
      </ul>
    </div>
    <div className="login-pattern" aria-hidden="true"/>
  </aside>;
}

export function Login() {
  const { request, setSession } = useApi();
  const router = useRouter();
  const action = useAction();
  const [shown, setShown] = useState(false);
  const [selected, setSelected] = useState<string>();
  const available = useData<{ accounts: DemoAccount[] }>("/auth/demo/accounts")?.data?.accounts ?? [];
  const accounts = [...available].sort((a, b) => accountOrder.indexOf(a.role) - accountOrder.indexOf(b.role));
  const choices = filters.filter(filter => accounts.some(account => filter.roles.includes(account.role)));
  const active = choices.find(filter => filter.label === selected);
  const visible = active ? accounts.filter(account => active.roles.includes(account.role)) : accounts;
  const signIn = (path: string, body: unknown) => action.run(async () => {
    const session = await request<Session>(path, { method: "POST", body });
    setSession(session);
    router.replace("/");
  });

  return <div className="login-layout">
    <LoginBrand/>
    <main className="login-content">
      <div className="login-form">
        <header className="login-heading">
          <h1>تسجيل الدخول</h1>
          {!!accounts.length && <p>سجّل الدخول ببيانات حسابك أو اختر أحد الحسابات التجريبية أدناه لاستكشاف صلاحيات النظام.</p>}
        </header>
        <Alert error={action.error}/>
        <section className="login-credentials" aria-labelledby="password-heading">
          <h2 id="password-heading">الدخول باسم المستخدم وكلمة المرور</h2>
          <form className="login-password" aria-labelledby="password-heading" onSubmit={event => {
            event.preventDefault();
            void signIn("/auth/login", Object.fromEntries(new FormData(event.currentTarget)));
          }}>
            <div className="login-fields">
              <label className="field">
                <span>اسم المستخدم</span>
                <span className="login-input">
                  <UserRound aria-hidden="true"/>
                  <input type="text" name="username" dir="ltr" autoComplete="username" autoCapitalize="none" spellCheck={false}
                    placeholder="أدخل اسم المستخدم" required maxLength={64}/>
                </span>
              </label>
              <div className="field">
                <label htmlFor="login-password">كلمة المرور</label>
                <div className="login-input login-input-password">
                  <LockKeyhole aria-hidden="true"/>
                  <input id="login-password" type={shown ? "text" : "password"} name="password" dir="ltr" autoComplete="current-password"
                    placeholder="أدخل كلمة المرور" required maxLength={128}/>
                  <button type="button" className="login-password-toggle" aria-controls="login-password"
                    aria-label={shown ? "إخفاء كلمة المرور" : "إظهار كلمة المرور"} onClick={() => setShown(!shown)}>
                    {shown ? <EyeOff aria-hidden="true"/> : <Eye aria-hidden="true"/>}
                  </button>
                </div>
              </div>
            </div>
            <button className="primary login-submit" type="submit" disabled={action.busy}>
              <LogIn aria-hidden="true"/>{action.busy ? "جارٍ تسجيل الدخول…" : "تسجيل الدخول"}
            </button>
          </form>
        </section>
        {!!accounts.length && <section className="demo-chooser" aria-labelledby="demo-heading">
          <div className="demo-heading">
            <h2 id="demo-heading">اختر حسابًا لتجربة النظام</h2>
            <div className="demo-filters" role="group" aria-label="تصفية الحسابات حسب الإدارة">
              <button type="button" aria-pressed={!active} aria-controls="demo-accounts" onClick={() => setSelected(undefined)}>
                الكل ({accounts.length})
              </button>
              {choices.map(filter => <button type="button" key={filter.label} aria-pressed={active === filter}
                aria-controls="demo-accounts" onClick={() => setSelected(filter.label)}>{filter.label}</button>)}
            </div>
          </div>
          <div className="demo-accounts" id="demo-accounts">
            {visible.map(account => {
              const title = `${account.name} — ${account.label}`;
              return <button key={account.id} type="button" className="demo-account" disabled={action.busy} aria-label={title}
                aria-describedby={account.id} onClick={() => { void signIn("/auth/demo/login", { id: account.id }); }}>
                <span className="demo-department">{account.department}</span>
                <strong>{title}</strong>
                <span className="demo-description" id={account.id}>{account.description}</span>
              </button>;
            })}
          </div>
        </section>}
      </div>
    </main>
  </div>;
}
