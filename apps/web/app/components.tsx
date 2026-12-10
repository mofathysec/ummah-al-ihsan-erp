"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { ArrowLeft, FileText, Inbox, Paperclip } from "lucide-react";
import { cloneElement, isValidElement, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ApiError, useApi, type Evidence, type Event, type PageData, type Tracked } from "./api";

const moneyFormat = new Intl.NumberFormat("ar-EG", { style: "currency", currency: "EGP", minimumFractionDigits: 2 });
const dateFormat = new Intl.DateTimeFormat("ar-EG", { timeZone: "Africa/Cairo", dateStyle: "medium" });
const timeFormat = new Intl.DateTimeFormat("ar-EG", { timeZone: "Africa/Cairo", dateStyle: "medium", timeStyle: "short" });
const integerFormat = new Intl.NumberFormat("ar-EG");
export const egp = (value: string | undefined) => value === undefined ? "—" : moneyFormat.format(value as unknown as number);
// API money is fixed-point. Pass the string to Intl and compare values in integer piastres.
export const piastres = (value: string) => BigInt(value.replace(".", ""));
export const day = (value: string | undefined) => value ? dateFormat.format(new Date(value)) : "—";
export const time = (value: string) => timeFormat.format(new Date(value));
export const integer = (value: number) => integerFormat.format(value);
export const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", dateStyle: "short" }).format(new Date());
export const ltr = (value: string | number) => <bdi dir="ltr">{value}</bdi>;
export function numeric(value: string) {
  return value.trim().replace(/[٠-٩۰-۹]/g, digit => String((digit.charCodeAt(0) - (digit.charCodeAt(0) < 1776 ? 1632 : 1776))))
    .replace(/[٫،]/g, ".").replace(/٬/g, "");
}

export const labels: Record<string, string> = {
  DRAFT: "مسودة", SUBMITTED: "مقدّم", RETURNED: "أعيد للتعديل", CONFIRMED: "مؤكد", REVERSED: "معكوس",
  APPROVED: "معتمد", REJECTED: "مرفوض", CANCELLED: "ملغى", PENDING: "بانتظار التحقق", UNCERTAIN: "قيد التحقيق",
  POSTED: "مثبت", VOID: "لم يُخصم", NONE: "لا يوجد", PARTIAL: "جزئي", FULL: "كامل",
  CASH: "نقدي", BANK: "بنكي", BANK_TRANSFER: "تحويل بنكي", CHEQUE: "شيك",
  RECEIPT: "تحصيل", PAYMENT: "دفعة", TRANSFER: "تحويل داخلي", REVERSAL: "عكس قيد",
  INCOME: "إيرادات", ASSET: "أصول", EXPENSE: "مصروف",
  ACCOUNTANT: "المالية · تأكيد التحصيل", ACCOUNTANT_FUNDING: "المالية · حجز التمويل",
  ACCOUNTANT_PAYMENT: "المالية · تسجيل الدفعة", PAYMENT_REVIEW: "المالية · التحقق من الدفعة",
  FUNDRAISER: "تنمية الموارد", OPERATIONS: "مقدم طلب الصرف", PROJECT_LEAD: "المعتمد المختص",
  EMPLOYEE: "الموظف", DIRECT_MANAGER: "المدير المباشر",
  PLANNED: "جديد", IN_PROGRESS: "جارٍ التنفيذ", COMPLETED: "مكتمل",
  ORGANIZATION: "جهة داعمة", INDIVIDUAL: "فرد",
  CREATED: "إنشاء السجل", UPDATED: "تحديث السجل", RESERVED: "حجز التمويل", PAYMENT_STARTED: "بدء دفعة يدوية",
  ATTACHMENT_ADDED: "إضافة مستند", PAYMENT_POSTED: "إثبات الدفع", PAYMENT_VOID: "تحقيق · لم يثبت خصم",
  PAYMENT_UNCERTAIN: "نتيجة غير مؤكدة", PAYMENT_REVERSED: "عكس الدفعة", CLOSED: "إغلاق الفترة",
  PROJECT_STAGE_CREATED: "إضافة مرحلة", PROJECT_STAGE_UPDATED: "تحديث المرحلة", PROJECT_STAGE_REOPENED: "إعادة فتح المرحلة",
  CASE_REGISTERED: "تسجيل الحالة", CASE_RESEARCH_UPDATED: "تحديث البحث وخطة التدخل", CASE_MEMBER_ADDED: "إضافة فرد",
  CASE_OPENED: "فتح الملف", CASE_CLOSED: "إغلاق الملف", CASE_ASSIGNED: "تغيير مسؤول المتابعة",
  CASE_REFERRAL_CREATED: "إحالة إلى مشروع", CASE_REFERRAL_ACCEPTED: "قبول الإحالة", CASE_REFERRAL_RETURNED: "إعادة الإحالة",
  CASE_TRANSITION: "انتقال إلى برنامج آخر", CASE_SERVICE_DELIVERED: "تقديم خدمة", CASE_FOLLOWUP_RECORDED: "توثيق متابعة",
  CASE_REFERRAL_EVIDENCE_ADDED: "إرفاق دليل خدمة", OPENED: "فتح الفترة", MATCHED: "مطابقة", UNMATCHED: "إلغاء المطابقة",
};

export function Badge({ value }: { value: string }) {
  return <span className={`badge badge-${value.toLowerCase()}`}>{labels[value] ?? value}</span>;
}

export function PageTitle({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return <header className="page-title"><div><h1>{title}</h1>{description && <p>{description}</p>}</div>{action}</header>;
}
export function Section({ title, action, children, id }: { title: string; action?: ReactNode; children: ReactNode; id?: string }) {
  return <section className="panel" id={id}><div className="panel-heading"><h2>{title}</h2>{action}</div>{children}</section>;
}
export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty"><Inbox aria-hidden="true" size={24}/><p>{children}</p></div>;
}
export function Loading() { return <p className="subtle" role="status">جارٍ التحميل…</p>; }
export function Alert({ error }: { error?: Error | string }) {
  if (!error) return null;
  return <div className="error" role="alert"><p>{typeof error === "string" ? error : error.message}</p></div>;
}
function validationIssue(error: Error | undefined, name: string) {
  return error instanceof ApiError ? error.fields.find(field => field.path === name || field.path.startsWith(name + ".")) : undefined;
}
export function FieldError({ error, name }: { error?: Error; name: string }) {
  const issue = validationIssue(error, name);
  return issue ? <small className="field-error">{issue.message}</small> : null;
}
export function Result<T>({ result, children }: { result?: { data?: T; error?: Error }; children: (data: T) => ReactNode }) {
  const { refresh } = useApi();
  if (result?.error) return <><Alert error={result.error}/><button type="button" className="secondary" onClick={refresh}>إعادة المحاولة</button></>;
  if (result?.data === undefined) return <Loading/>;
  return children(result.data);
}
export function Field({ label, children, error, name, hint }: { label: string; children: ReactNode; error?: Error; name?: string; hint?: string }) {
  const identifier = useId();
  const issue = name && validationIssue(error, name);
  const descriptions = [hint && identifier + "-hint", issue && identifier + "-error"].filter(Boolean).join(" ") || undefined;
  const field = isValidElement<{ id?: string; "aria-describedby"?: string; "aria-invalid"?: boolean }>(children)
    ? cloneElement(children, { id: identifier, "aria-describedby": descriptions, "aria-invalid": issue ? true : undefined })
    : children;
  return <div className="field"><label htmlFor={identifier}>{label}</label>{field}
    {hint && <small className="subtle" id={identifier + "-hint"}>{hint}</small>}
    {issue && <small className="field-error" id={identifier + "-error"}>{issue.message}</small>}
  </div>;
}
export function DataTable({ headers, rows, empty, rowIds }: { headers: string[]; rows: ReactNode[][]; empty?: string; rowIds?: string[] }) {
  if (!rows.length) return <Empty>{empty ?? "لا توجد سجلات مطابقة."}</Empty>;
  return <div className="table-wrap"><table><thead><tr>{headers.map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
    <tbody>{rows.map((row, index) => <tr id={rowIds?.[index]} key={rowIds?.[index] ?? index}>{row.map((cell, column) => <td key={column}>{cell}</td>)}</tr>)}</tbody></table></div>;
}
export function Facts({ values }: { values: [string, ReactNode][] }) {
  return <dl className="facts">{values.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value ?? "—"}</dd></div>)}</dl>;
}
export function RecordLink({ href, children, onNavigate }: { href: string; children: ReactNode; onNavigate?: () => void }) {
  return <Link className="record-link" href={href} onNavigate={onNavigate}>{children} <ArrowLeft size={15} aria-hidden="true"/></Link>;
}
export function ListControls({ search, setSearch, status, setStatus, statuses, placeholder, filters, onClear }: {
  search: string; setSearch: (value: string) => void; status?: string; setStatus?: (value: string) => void; statuses?: string[]; placeholder?: string; filters?: ReactNode;
  onClear?: () => void;
}) {
  const [text, setText] = useState(search);
  return <form className="toolbar" onSubmit={event => { event.preventDefault(); setSearch(text); }}>
    <Field label="بحث"><input type="search" value={text} onChange={event => setText(event.target.value)} placeholder={placeholder ?? "اسم أو رقم السجل"}/></Field>
    {setStatus && statuses && <Field label="الحالة"><select value={status} onChange={event => setStatus(event.target.value)}><option value="">جميع الحالات</option>
      {statuses.map(value => <option key={value} value={value}>{labels[value]}</option>)}</select></Field>}
    {filters}<button className="secondary" type="submit">بحث</button>
    {onClear && <button className="secondary" type="button" onClick={() => { setText(""); onClear(); }}>مسح الفلاتر</button>}
  </form>;
}

export function useListLocation() {
  const pathname = usePathname();
  const params = useSearchParams();
  const requestedPage = params.get("page");
  const page = requestedPage && /^[1-9]\d{0,4}$/.test(requestedPage) ? Number(requestedPage) : 1;
  const replace = (next: URLSearchParams) => window.history.replaceState(null, "", pathname + (next.size ? "?" + next : ""));
  const update = (values: Record<string, string>, resetPage = true) => {
    const next = new URLSearchParams(window.location.search);
    if (resetPage) next.delete("page");
    for (const [key, value] of Object.entries(values)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    replace(next);
  };
  return {
    params, page, update,
    onPage: (value: number) => update({ page: value === 1 ? "" : String(value) }, false),
    clear: () => replace(new URLSearchParams()),
    record: (id: string) => {
      const inbox = pathname.endsWith("/inbox");
      const saved = new URLSearchParams();
      if (inbox) saved.set("fromInbox", "1");
      if (params.size) saved.set("fromList", params.toString());
      return pathname.replace(/\/inbox$/, "") + "/" + id + (saved.size ? "?" + saved : "");
    },
  };
}

export function ListBack({ base, label }: { base: string; label: string }) {
  const saved = useSearchParams().get("fromList");
  return <Link className="secondary" href={base + (saved ? "?" + new URLSearchParams(saved).toString() : "")}>{label}</Link>;
}

export function ResultCount({ count, visible }: { count: number; visible: number }) {
  return <p className="subtle" role="status">إجمالي النتائج {integer(count)} · في هذه الصفحة {integer(visible)}</p>;
}
export function Pagination<T>({ data, onPage }: { data: PageData<T>; onPage: (page: number) => void }) {
  const pages = Math.max(1, Math.ceil(data.count / data.pageSize));
  if (pages < 2 && data.page === 1) return null;
  return <nav className="pagination" aria-label="صفحات النتائج"><button type="button" className="secondary" disabled={data.page <= 1} onClick={() => onPage(data.page - 1)}>السابق</button>
    <span>{integer(data.page)} من {integer(pages)}</span><button type="button" className="secondary" disabled={data.page >= pages} onClick={() => onPage(data.page + 1)}>التالي</button></nav>;
}

export function useAction() {
  const [error, setError] = useState<Error>();
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  async function run(action: () => Promise<void>) {
    if (locked.current) return false;
    locked.current = true;
    setBusy(true);
    setError(undefined);
    try { await action(); return true; }
    catch (error) { setError(error instanceof Error ? error : new Error("تعذّر إكمال الطلب.")); return false; }
    finally { locked.current = false; setBusy(false); }
  }
  return { error, busy, run, clear: () => setError(undefined) };
}

export function ActionDialog({ title, button, children, onSubmit, destructive, onOpen }: {
  title: string; button?: string; children: (error?: Error) => ReactNode;
  onSubmit: (data: FormData) => Promise<void>; destructive?: boolean; onOpen?: () => void;
}) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const action = useAction();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (open && !dialog.current?.open) dialog.current?.showModal();
  }, [open]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    if (await action.run(() => onSubmit(data))) dialog.current?.close();
  }
  return <><button className={destructive ? "danger-outline" : "secondary"} type="button" onClick={() => { form.current?.reset(); action.clear(); onOpen?.(); setOpen(true); }}>{button ?? title}</button>
    <dialog ref={dialog} aria-labelledby={titleId} onClose={() => setOpen(false)} onCancel={event => { if (action.busy) event.preventDefault(); }}>
      <form ref={form} onSubmit={submit} className="stack">
        <h2 id={titleId}>{title}</h2><Alert error={action.error}/>{children(action.error)}
        <div className="actions"><button type="submit" className={destructive ? "danger" : "primary"} disabled={action.busy}>{action.busy ? "جارٍ التنفيذ…" : "تأكيد"}</button>
          <button type="button" className="secondary" disabled={action.busy} onClick={() => dialog.current?.close()}>رجوع</button></div>
      </form>
    </dialog></>;
}
export function Timeline({ events, id }: { events: Event[]; id?: string }) {
  return <Section id={id} title="سجل الأحداث">{events.length ? <ol className="timeline">{events.map(event => <li key={event.number}>
    <span className="timeline-point" aria-hidden="true"/><div><strong>{labels[event.action] ?? event.action}</strong><div className="subtle">{event.actor.name} · {event.happenedOn ? <>حدثت {day(event.happenedOn)}{event.createdAt && <> · سُجّلت {time(event.createdAt)}</>}</> : time(event.createdAt)}</div>
      {event.reason && <p>{event.reason}</p>}</div>
  </li>)}</ol> : <Empty>لا توجد أحداث مسجلة.</Empty>}</Section>;
}
function Files({ files }: { files: Evidence[] }) {
  return files.length ? <ul className="files">{files.map(file => <li key={file.id}><a href={`/api/v1/attachments/${file.id}`}><FileText size={16} aria-hidden="true"/> {file.filename}</a></li>)}</ul>
    : <p className="subtle">لا توجد مرفقات.</p>;
}
export function Attachments({ record, path, canUpload, id }: { record: Tracked; path: string; canUpload?: boolean; id?: string }) {
  const { request, refresh } = useApi();
  const action = useAction();
  return <Section title="المستندات الداعمة" id={id}><Files files={record.attachments}/>{canUpload && <>
    <Alert error={action.error}/><form className="toolbar" onSubmit={event => {
      event.preventDefault();
      const form = event.currentTarget;
      const data = new FormData(form);
      void action.run(async () => {
        await request(`/${path}/${record.id}/attachments`, { method: "POST", body: data });
        form.reset(); refresh();
      });
    }}><Field label="إضافة مستند" hint="PDF أو JPEG أو PNG، حتى ٥ ميغابايت"><input name="file" type="file" accept="application/pdf,image/jpeg,image/png" required/></Field>
      <button className="secondary" type="submit" disabled={action.busy}><Paperclip size={15} aria-hidden="true"/> إرفاق</button></form></>}</Section>;
}

export function DocumentSummary({ title, purpose, amount, status, next, action, links }: {
  title: string; purpose?: string; amount: string; status: string; next?: string | null; action?: ReactNode; links?: ReactNode;
}) {
  return <header className="document-summary">
    <PageTitle title={title} description={purpose} action={<div className="actions">{action}<Badge value={status}/></div>}/>
    <Facts values={[["المبلغ", egp(amount)], ["الجهة المسؤولة تالياً", next ? labels[next] : "—"]]}/>
    {links && <nav className="document-jumps" aria-label="أقسام المستند">{links}</nav>}
  </header>;
}

export function useDocumentAnchor(loaded: boolean) {
  useEffect(() => {
    if (!loaded || !window.location.hash) return;
    const target = document.getElementById(window.location.hash.slice(1));
    if (target instanceof HTMLDetailsElement) target.open = true;
    target?.scrollIntoView({ block: "start" });
  }, [loaded]);
}
