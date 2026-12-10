"use client";

import Link from "next/link";
import { Printer } from "lucide-react";
import type { ReactNode } from "react";
import { useData, type Evidence, type JournalLink } from "./api";
import { FoundationName, Wordmark } from "./brand";
import { Badge, Facts, Result, day, egp, labels, ltr } from "./components";
import type { Receipt } from "./fundraising";
import type { Expense } from "./operations";
import "./print-document.css";

function PrintTable({ title, headers, rows }: { title: string; headers: string[]; rows: ReactNode[][] }) {
  return <table className="print-table">
    <caption>{title}</caption>
    <thead><tr>{headers.map(heading => <th scope="col" key={heading}>{heading}</th>)}</tr></thead>
    <tbody>{rows.map((row, index) => <tr key={index}>{row.map((cell, column) => <td key={column}>{cell}</td>)}</tr>)}</tbody>
  </table>;
}

function PrintEvidence({ files }: { files: Evidence[] }) {
  if (!files.length) return null;
  return <section className="print-evidence"><h2>المستندات الداعمة</h2>
    <ul>{files.map(file => <li key={file.id}><bdi dir="auto">{file.filename}</bdi></li>)}</ul>
  </section>;
}

function DocumentSheet({ title, number, date, dateLabel = "التاريخ", amount, status, original, reverse, details, evidence, back, children }: {
  title: string; number: string; date?: string; dateLabel?: string; amount: string; status: string;
  original?: JournalLink; reverse?: JournalLink; details: [string, ReactNode][]; evidence: Evidence[]; back: string; children?: ReactNode;
}) {
  const recorded = ["POSTED", "CONFIRMED", "REVERSED"].includes(status);
  const notice = status === "REVERSED" ? "مستند معكوس · محفوظ لأغراض المراجعة"
    : status === "VOID" ? "ملغاة · لم يُثبت خصم هذه الدفعة"
      : !recorded ? "نسخة للمعاينة · المستند غير مرحّل" : null;

  async function print() {
    await document.fonts.ready;
    await Promise.all(Array.from(document.querySelectorAll<HTMLImageElement>(".print-sheet img")).map(image => image.decode().catch(() => undefined)));
    window.print();
  }

  return <>
    <div className="print-controls"><Link className="secondary" href={back}>العودة إلى تفاصيل المستند</Link>
      <button className="primary" type="button" onClick={() => void print()}><Printer size={17} aria-hidden="true"/> طباعة المستند</button>
    </div>
    <article className="print-sheet" aria-label={title}>
      <header className="print-letterhead">
        <div><h1>{title}</h1><p className="print-number">{ltr(number)}</p></div>
        <div className="print-brand"><Wordmark eager/><FoundationName/></div>
      </header>
      <div className="print-status"><Badge value={status}/>{notice && <strong>{notice}</strong>}</div>
      <Facts values={[
        [dateLabel, day(date)], ["المبلغ", egp(amount)], ...details,
        ...(original ? [["القيد الأصلي", ltr(`J-${original.number}`)] as [string, ReactNode]] : []),
        ...(reverse ? [
          ["القيد العكسي", ltr(`J-${reverse.number}`)] as [string, ReactNode],
          ["تاريخ العكس", day(reverse.date)] as [string, ReactNode],
          ["سبب العكس", reverse.reason] as [string, ReactNode],
        ] : []),
      ]}/>
      {children}
      <PrintEvidence files={evidence}/>
    </article>
  </>;
}

function ReceiptPrint({ id }: { id: string }) {
  const receipt = useData<Receipt>("/receipts/" + id);
  return <Result result={receipt}>{row => <DocumentSheet title="إيصال تحصيل" number={`R-${row.number}`} date={row.date}
    amount={row.amount} status={row.status} original={row.journal} reverse={row.journal?.reversal} evidence={row.attachments}
    back={`/receipts/${row.id}`} details={[
      ["المتبرع", row.donor?.name ?? "فاعل خير"], ["الغرض", row.instruction ?? row.campaign?.purpose ?? row.allocations.map(item => item.fund.name).join("، ")],
      ["الخزينة", row.treasury.name], ["طريقة التحصيل", labels[row.method]], ["مرجع التحصيل", ltr(row.reference)],
    ]}>
    <PrintTable title="توزيع التحصيل" headers={["الصندوق", "المبلغ", "طريقة التمويل"]} rows={row.allocations.map(allocation => [
      allocation.fund.name, egp(allocation.amount), allocation.pooled ? "تمويل مجمّع" : "تخصيص مباشر للتحصيل",
    ])}/>
  </DocumentSheet>}</Result>;
}

function PaymentPrint({ expenseId, paymentId }: { expenseId: string; paymentId: string }) {
  const expense = useData<Expense>("/expenses/" + expenseId);
  return <Result result={expense}>{row => {
    const payment = row.payments.find(item => item.id === paymentId);
    if (!payment) return <p role="alert">سند الصرف غير متاح.</p>;
    const sources = payment.uses.flatMap(use => {
      const reservation = row.reserves.find(entry => entry.id === use.reservationId);
      return reservation ? [[reservation.fund.name, egp(use.amount), reservation.specificallyAssigned ? "تخصيص مباشر" : "تمويل مجمّع"]] : [];
    });
    return <DocumentSheet title="سند صرف" number={`P-${payment.number}`} date={payment.date ?? payment.createdAt}
      dateLabel={payment.date ? "تاريخ الإثبات" : "تاريخ إنشاء الدفعة"} amount={payment.amount} status={payment.status}
      original={payment.journal} reverse={payment.journal?.reversal} evidence={[...row.attachments, ...payment.attachments]}
      back={`/expenses/${row.id}#payment-${payment.id}`} details={[
        ["المستفيد", row.payee], ["الغرض", row.purpose], ["المشروع", row.project.name], ["الخزينة", payment.treasury.name],
        ["طلب الصرف", ltr(`E-${row.number}`)], ["مرجع الدفع", payment.reference ? ltr(payment.reference) : "قيد التحقق"],
      ]}>
      {sources.length > 0 && <PrintTable title="تمويل الدفعة" headers={["الصندوق", "مبلغ الدفعة من المصدر", "نوع التخصيص"]} rows={sources}/>}
      <PrintTable title="بنود طلب الصرف المرتبط" headers={["البند", "قيمة البند في الطلب"]} rows={row.lines.map(line => [line.description, egp(line.amount)])}/>
    </DocumentSheet>;
  }}</Result>;
}

export function PrintDocument({ receiptId, expenseId, paymentId }: { receiptId?: string; expenseId?: string; paymentId?: string }) {
  return <main className="print-layout" lang="ar" dir="rtl">
    {receiptId ? <ReceiptPrint id={receiptId}/> : expenseId && paymentId ? <PaymentPrint expenseId={expenseId} paymentId={paymentId}/> : null}
  </main>;
}
