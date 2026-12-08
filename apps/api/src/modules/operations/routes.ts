import type { Router } from "express";
import { financialTransaction } from "../../db.js";
import { route } from "../../http.js";
import { pageQuery } from "../../validation.js";
import { financeReaders } from "../identity/security.js";
import { changeExpense, changeInput, expenseDetail, expenseInput, listExpenses, saveExpense } from "./service.js";

const tags = ["Operations"];
const readers = ["OPERATIONS" as const, "PROJECT_LEAD" as const, ...financeReaders];

export function operationsRoutes(router: Router) {
  route(router, "get", "/expenses", { tags, summary: "List scoped expenses and pending approvals", roles: readers, query: pageQuery }, ({ actor, query }) =>
    listExpenses(actor, query));
  route(router, "get", "/expenses/:id", { tags, summary: "Expense, approval history, funding, and settlements", roles: readers }, ({ actor, id }) =>
    expenseDetail(actor, id));
  route(router, "post", "/expenses", { tags, summary: "Draft an expense request", roles: ["OPERATIONS"], body: expenseInput }, ({ actor, body }) =>
    financialTransaction(tx => saveExpense(tx, actor, body)));
  route(router, "patch", "/expenses/:id", { tags, summary: "Revise an expense draft", roles: ["OPERATIONS"], body: expenseInput }, ({ actor, body, id }) =>
    financialTransaction(tx => saveExpense(tx, actor, body, id)));
  route(router, "post", "/expenses/:id/review", { tags, summary: "Submit, review, reopen, or cancel an expense", roles: readers.filter(role => role !== "AUDITOR"), body: changeInput }, ({ actor, body, id }) =>
    financialTransaction(tx => changeExpense(tx, actor, id, body)));
}
