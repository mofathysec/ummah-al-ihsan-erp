import type { Router } from "express";
import { Prisma } from "@prisma/client";
import { db, decimal, total } from "../../db.js";
import { found } from "../../errors.js";
import { balances, consumed, fundBalances, reservationUse, unspent } from "../finance/funding.js";
import { route } from "../../http.js";
import { pageQuery, pageResult, pageSize, skip } from "../../validation.js";
import { actorView } from "../audit/service.js";
import { financeReaders } from "../identity/security.js";

const tags = ["Reporting"];
const readers = [...financeReaders, "DIRECTOR" as const];
const reportQuery = pageQuery.pick({ page: true, search: true });

async function summary() {
  return db.$transaction(async tx => {
    const [funds, treasuries, cash, fundValues, donation, expenses] = await Promise.all([
      tx.fund.findMany({ orderBy: { name: "asc" } }),
      tx.treasury.findMany({ orderBy: { name: "asc" } }),
      tx.journalLine.groupBy({ by: ["treasuryId"], where: { treasuryId: { not: null } }, _sum: { debit: true, credit: true } }),
      fundBalances(tx),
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
  route(router, "get", "/reports/finance", {
    tags, summary: "Authoritative finance balances; director receives institution-wide totals only", roles: readers, query: reportQuery,
  }, async ({ actor, query }) => {
    const report = await summary();
    if (actor.role === "DIRECTOR") return { asOf: report.asOf, totals: report.totals };
    if (!query.page && !query.search) return report;
    const matching = report.funds.filter(row => row.name.toLocaleLowerCase("ar").includes(query.search?.toLocaleLowerCase("ar") ?? ""));
    const funds = matching.slice(skip(query), skip(query) + pageSize);
    return {
      ...report, funds, fundPage: pageResult(funds, matching.length, query),
      filteredTotals: {
        received: total(matching, row => row.received), paid: total(matching, row => row.paid),
        reserved: total(matching, row => row.reserved), available: total(matching, row => row.available),
        remaining: total(matching, row => row.remaining),
      },
    };
  });
  route(router, "get", "/reports/funds/:id", {
    tags, summary: "Fund balances and reservation movements", roles: financeReaders, query: pageQuery.pick({ page: true }),
  }, ({ id, query }) => db.$transaction(async tx => {
    const fund = found(await tx.fund.findUnique({ where: { id } }));
    const where = { fundId: id };
    const [balance, reservations, count] = await Promise.all([
      balances(tx, id),
      tx.reservation.findMany({
        where, skip: skip(query), take: pageSize, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        include: { ...reservationUse, expense: { select: { id: true, number: true, purpose: true } } },
      }),
      tx.reservation.count({ where }),
    ]);
    return {
      fund, ...balance,
      ...pageResult(reservations.map(row => ({
        id: row.id, createdAt: row.createdAt, expense: row.expense, amount: row.amount, released: row.released,
        paid: consumed(row), reserved: unspent(row), specificallyAssigned: Boolean(row.allocationId),
      })), count, query),
    };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead }));
  route(router, "get", "/reports/finance.csv", { tags, summary: "Export fund balances as CSV", roles: financeReaders, query: reportQuery.pick({ search: true }), download: "text/csv" },
    async ({ res, query }) => {
      const report = await summary();
      const text = (value: string) => '"' + (/^[=+@\-\t\r]/.test(value) ? "'" : "") + value.replaceAll('"', '""') + '"';
      const rows = report.funds.filter(row => row.name.toLocaleLowerCase("ar").includes(query.search?.toLocaleLowerCase("ar") ?? "")).map(row => [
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
