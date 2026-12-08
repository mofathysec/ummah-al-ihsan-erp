import type { Router } from "express";
import { Prisma } from "@prisma/client";
import { db, decimal, total, type Money } from "../../db.js";
import { route } from "../../http.js";
import { pageQuery, pageResult, pageSize, skip } from "../../validation.js";
import { actorView } from "../audit/service.js";
import { financeReaders } from "../identity/security.js";

const tags = ["Reporting"];
const readers = [...financeReaders, "DIRECTOR" as const];

async function summary() {
  return db.$transaction(async tx => {
    const [funds, treasuries, cash, fundValues, donation, expenses] = await Promise.all([
      tx.fund.findMany({ orderBy: { name: "asc" } }),
      tx.treasury.findMany({ orderBy: { name: "asc" } }),
      tx.journalLine.groupBy({ by: ["treasuryId"], where: { treasuryId: { not: null } }, _sum: { debit: true, credit: true } }),
      tx.$queryRaw<{ fundId: string; received: Money; reserved: Money; paid: Money }[]>`
        WITH income AS (
          SELECT a."fundId", sum(a.amount) AS received FROM "ReceiptAllocation" a
          JOIN "Receipt" r ON r.id = a."receiptId" WHERE r.status = 'CONFIRMED' GROUP BY a."fundId"
        ), expense AS (
          SELECT v."fundId", sum(v.amount - v.released) AS committed, sum(coalesce(u.paid, 0)) AS paid
          FROM "Reservation" v LEFT JOIN (
            SELECT u."reservationId", sum(u.amount) AS paid FROM "PaymentUse" u
            JOIN "Payment" p ON p.id = u."paymentId" WHERE p.status = 'POSTED' GROUP BY u."reservationId"
          ) u ON u."reservationId" = v.id GROUP BY v."fundId"
        )
        SELECT f.id AS "fundId", coalesce(i.received, 0) AS received,
          coalesce(e.committed - e.paid, 0) AS reserved, coalesce(e.paid, 0) AS paid
        FROM "Fund" f LEFT JOIN income i ON i."fundId" = f.id LEFT JOIN expense e ON e."fundId" = f.id
      `,
      tx.journalLine.aggregate({ where: { account: { kind: "INCOME" } }, _sum: { debit: true, credit: true } }),
      tx.journalLine.aggregate({ where: { account: { kind: "EXPENSE" } }, _sum: { debit: true, credit: true } }),
    ]);
    const byFund = new Map(fundValues.map(row => [row.fundId, row]));
    const byTreasury = new Map(cash.map(row => [row.treasuryId, row._sum]));
    const fundsWithValues = funds.map(fund => {
      const { received, reserved, paid } = byFund.get(fund.id) ?? { received: decimal(0), reserved: decimal(0), paid: decimal(0) };
      return { ...fund, received, reserved, paid, available: received.minus(reserved).minus(paid), remaining: received.minus(paid) };
    });
    const treasuriesWithBalances = treasuries.map(treasury => {
      const sums = byTreasury.get(treasury.id);
      return { ...treasury, balance: (sums?.debit ?? decimal(0)).minus(sums?.credit ?? decimal(0)) };
    });
    return {
      asOf: new Date(),
      totals: {
        received: total(fundsWithValues, row => row.received), reserved: total(fundsWithValues, row => row.reserved),
        paid: total(fundsWithValues, row => row.paid), available: total(fundsWithValues, row => row.available),
        remaining: total(fundsWithValues, row => row.remaining), cash: total(treasuriesWithBalances, row => row.balance),
        donationIncome: (donation._sum.credit ?? decimal(0)).minus(donation._sum.debit ?? decimal(0)),
        ledgerExpense: (expenses._sum.debit ?? decimal(0)).minus(expenses._sum.credit ?? decimal(0)),
      },
      funds: fundsWithValues, treasuries: treasuriesWithBalances,
    };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}

export function reportingRoutes(router: Router) {
  route(router, "get", "/reports/finance", { tags, summary: "Authoritative finance balances; director receives institution-wide totals only", roles: readers },
    async ({ actor }) => {
      const report = await summary();
      return actor.role === "DIRECTOR" ? { asOf: report.asOf, totals: report.totals } : report;
    });
  route(router, "get", "/reports/finance.csv", { tags, summary: "Export fund balances as CSV", roles: financeReaders, download: "text/csv" },
    async ({ res }) => {
      const report = await summary();
      const text = (value: string) => '"' + (/^[=+@\-\t\r]/.test(value) ? "'" : "") + value.replaceAll('"', '""') + '"';
      const rows = report.funds.map(row => [
        text(row.name), row.received.toFixed(2), row.reserved.toFixed(2), row.paid.toFixed(2), row.available.toFixed(2), row.remaining.toFixed(2),
      ].join(","));
      res.attachment("fund-balances-egp.csv").type("text/csv").send("\uFEFFالصندوق,التحصيل,الحجز,المدفوع,المتاح,المتبقي\r\n" + rows.join("\r\n"));
    });
  route(router, "get", "/audit/finance", { tags, summary: "Financial audit trail", roles: financeReaders, query: pageQuery }, async ({ query }) => {
    const where = { kind: { in: ["RECEIPT", "EXPENSE", "PAYMENT", "TRANSFER", "PERIOD", "STATEMENT"] } } satisfies Prisma.AuditEventWhereInput;
    const [items, count] = await db.$transaction([
      db.auditEvent.findMany({ where, orderBy: { number: "desc" }, skip: skip(query), take: pageSize, include: { actor: { select: actorView } } }),
      db.auditEvent.count({ where }),
    ]);
    return pageResult(items, count, query);
  });
}
