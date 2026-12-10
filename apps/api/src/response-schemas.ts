import { Method, PaymentState, ReceiptState, ReviewState, SourceKind } from "@prisma/client";
import { z } from "zod";

const uuid = z.uuid();
const money = z.string().regex(/^-?\d+\.\d{2}$/).describe("EGP decimal string, two fractional digits");
const timestamp = z.iso.datetime({ offset: true });
const day = timestamp.describe("Accounting date encoded at UTC midnight; treat it as a calendar date");
const named = z.looseObject({ id: uuid, name: z.string() });
const document = z.looseObject({ id: uuid, number: z.number().int() });
const event = z.looseObject({ number: z.string(), actor: named, action: z.string(), reason: z.string().nullable(), createdAt: timestamp });
const attachment = z.looseObject({ id: uuid, filename: z.string(), mediaType: z.string(), bytes: z.number().int() });
const tracked = { events: z.array(event), attachments: z.array(attachment) };
const journalLink = document.extend({ date: day, reason: z.string().nullable() });
const state = z.string().nullable();
const receipt = document.extend({
  amount: money, date: day, method: z.enum(Method), reference: z.string(), status: z.enum(ReceiptState),
  treasuryId: uuid, donorId: uuid.nullable(), campaignId: uuid.nullable(), pledgeId: uuid.nullable(),
  instruction: z.string().nullable(),
});
const receiptDetail = receipt.extend({
  ...tracked,
  creator: named, donor: named.nullable(), treasury: z.looseObject({ name: z.string() }),
  nextRole: state, journal: journalLink.nullable(),
  allocations: z.array(z.looseObject({ id: uuid, fundId: uuid, receiptId: uuid, fund: named, amount: money, pooled: z.boolean() })),
  uses: z.array(z.looseObject({ id: uuid, amount: money, released: money, expense: document })),
});
const expense = document.extend({ projectId: uuid, purpose: z.string(), payee: z.string(), amount: money, status: z.enum(ReviewState) });
const commitment = {
  reserved: money, paid: money, outstanding: money, nextRole: state,
  fundingStatus: z.enum(["NONE", "PARTIAL", "FULL"]), paymentStatus: z.enum(["NONE", "PARTIAL", "FULL"]),
};
const reservation = z.looseObject({ id: uuid, expenseId: uuid, fundId: uuid, allocationId: uuid.nullable(), amount: money, released: money });
const payment = document.extend({
  treasuryId: uuid, expenseId: uuid, amount: money, status: z.enum(PaymentState),
  date: day.nullable(), reference: z.string().nullable(),
});
const expenseDetail = expense.extend({
  ...tracked, ...commitment, project: named, creator: named, canApprove: z.boolean(),
  approvers: z.array(named), eligibleFunding: z.array(named.extend({ available: money })).optional(), lines: z.array(z.looseObject({ id: uuid, description: z.string(), amount: money })),
  reserves: z.array(reservation.omit({ allocationId: true }).extend({
    fund: z.looseObject({ name: z.string(), restriction: z.string().nullable() }), paid: money, unused: money,
    specificallyAssigned: z.boolean(), receipt: document.optional().describe("Only present when the source is specifically assigned and the caller can read financial records"),
  })),
  payments: z.array(payment.extend({ ...tracked, journal: journalLink.nullable() })),
});
const ledgerLine = z.looseObject({ id: uuid, accountId: uuid, treasuryId: uuid.nullable(), debit: money, credit: money });
const journal = journalLink.extend({
  kind: z.enum(SourceKind), lines: z.array(ledgerLine), periodId: uuid,
  receiptId: uuid.nullable(), paymentId: uuid.nullable(), transferId: uuid.nullable(), reversesId: uuid.nullable(),
});
const balances = z.looseObject({ received: money, reserved: money, paid: money, available: money, remaining: money });
const treasury = named.extend({ kind: z.enum(["CASH", "BANK"]), active: z.boolean() });
const leave = document.extend({ start: day, end: day, reason: z.string(), status: z.enum(ReviewState), employeeId: uuid });
const period = z.looseObject({ id: uuid, label: z.string(), start: day, end: day, closedAt: timestamp.nullable() });
const statement = z.looseObject({ id: uuid, treasuryId: uuid, date: day, amount: money, reference: z.string(), lineId: uuid.nullable() });
const pagination = <T extends z.ZodType>(item: T) => z.looseObject({
  items: z.array(item), count: z.number().int(), page: z.number().int(), pageSize: z.number().int(),
});
const project = named.extend({
  state: z.enum(["PLANNED", "IN_PROGRESS", "COMPLETED"]), purpose: z.string(), lead: named.nullable(),
  department: named, startDate: day.nullable(), endDate: day.nullable(), target: money.nullable(),
  code: z.string().nullable(), location: z.string().nullable(), draft: z.boolean(),
});
const donor = named.extend({ number: z.number().int(), kind: z.enum(["INDIVIDUAL", "ORGANIZATION"]), active: z.boolean() });
const ok = z.object({ ok: z.boolean() });
const schemas: Record<string, z.ZodType> = {
  "get /health": z.object({ status: z.literal("ready") }),
  "post /auth/logout": ok,
  "get /receipts": pagination(receipt.extend({ nextRole: state, fundNames: z.array(z.string()) })),
  "get /receipts/:id": receiptDetail,
  "post /receipts": receipt,
  "patch /receipts/:id": receipt,
  "post /receipts/:id/submit": receipt,
  "post /receipts/:id/return": receipt,
  "post /receipts/:id/confirm": document.extend({ status: z.literal("CONFIRMED"), journalId: uuid }),
  "get /expenses": pagination(expense.extend(commitment)),
  "get /expenses/:id": expenseDetail,
  "post /expenses": expense,
  "patch /expenses/:id": expense,
  "post /expenses/:id/review": expense,
  "post /expenses/:id/reserve": z.object({ id: uuid, reservations: z.array(reservation) }),
  "post /expenses/:id/payments": payment,
  "post /payments/:id/decision": payment.extend({ journalId: uuid.optional() }),
  "get /journals": pagination(journal.extend({ movementAmount: money })),
  "get /journals/:id": journal,
  "post /journals/:id/reverse": journalLink.extend({ journalId: uuid }),
  "get /periods": z.array(period),
  "post /periods": period,
  "post /periods/:id/close": period,
  "get /treasuries": z.array(treasury),
  "get /funds": z.array(named.extend({ restriction: z.string().nullable() })),
  "get /funds/:id/sources": z.object({
    fund: named, pooled: balances,
    specific: z.array(balances.extend({ id: uuid, receipt: document, amount: money })),
  }),
  "get /reports/funds/:id": pagination(z.looseObject({
    id: uuid, createdAt: timestamp, expense: document, amount: money, released: money, paid: money, reserved: money, specificallyAssigned: z.boolean(),
  })).extend({ ...balances.shape, fund: named }),
  "get /reports/finance": z.looseObject({
    asOf: timestamp,
    totals: balances.extend({ cash: money, donationIncome: money, ledgerExpense: money }),
    funds: z.array(named.extend(balances.shape)).optional(),
    treasuries: z.array(treasury.extend({ balance: money })).optional(),
  }),
  "get /reconciliation/:id": z.looseObject({
    treasury, statementTotal: money, ledgerTotal: money, difference: money,
    unmatchedStatementTotal: money, unmatchedLedgerTotal: money, openStatementCount: z.number().int(), openMovementCount: z.number().int(),
    statements: z.array(statement), movements: z.array(z.looseObject({ id: uuid, amount: money, journal: document })),
  }),
  "get /statements/:id": statement.extend(tracked),
  "get /statements/:id/candidates": pagination(ledgerLine.extend({ amount: money, journal: document })),
  "post /statements": statement,
  "post /statements/:id/match": statement,
  "post /statements/:id/unmatch": statement,
  "get /leave": pagination(leave.extend({ nextRole: state })),
  "get /leave/:id": leave.extend({ ...tracked, canReview: z.boolean(), nextRole: state }),
  "post /leave": leave,
  "patch /leave/:id": leave,
  "post /leave/:id/review": leave,
  "get /pledges": pagination(document.extend({ amount: money, collected: money, outstanding: money })),
  "get /donors": pagination(donor),
  "get /donors/:id": pagination(receipt.pick({ id: true, number: true, date: true, status: true, amount: true })).extend({
    donor, confirmed: money, lastReceipt: day.nullable(), outstanding: money, projects: z.array(named),
  }),
  "get /project-directory": pagination(project.extend({ totals: balances.nullable(), collected: money.nullable() })).extend({
    asOf: z.iso.date(), leads: z.array(named),
  }),
  "get /project-directory/:id": z.looseObject({
    project, totals: balances.nullable(), collected: money.nullable(), asOf: z.iso.date(), canSeeMovements: z.boolean(),
    pledges: z.object({ promised: money, collected: money, outstanding: money }).nullable(),
    pending: z.array(document.extend({ purpose: z.string(), approvers: z.array(named) })),
    states: z.array(z.object({ status: z.enum(ReviewState), count: z.number().int() })),
  }),
  "get /project-directory/:id/movements": pagination(z.looseObject({
    id: uuid, kind: z.enum(["FUNDING", "PAID", "RESERVED"]), date: timestamp, amount: money, fund: z.string(),
    receiptId: uuid.nullable().optional(), expenseId: uuid.nullable(), paymentId: uuid.nullable(),
  })).extend({ project: named, asOf: z.iso.date(), totals: balances, collected: money }),
  "get /project-directory/:id/records": pagination(z.union([
    expense.pick({ id: true, number: true, purpose: true, amount: true, status: true }),
    attachment.pick({ id: true, filename: true }).extend({ createdAt: timestamp, kind: z.string() }),
  ])),
  "get /audit/finance": pagination(event.extend({ kind: z.string(), recordId: uuid })),
};
const arrays = new Set(["/users", "/departments", "/projects", "/approval-rules", "/campaigns", "/accounts"]);
export function responseSchema(method: string, path: string): z.ZodType {
  return schemas[method + " " + path] ?? (path.endsWith("/attachments") ? attachment
    : method === "get" && arrays.has(path) ? z.array(z.looseObject({ id: uuid }))
      : method === "get" && ["/employees", "/donors"].includes(path) ? pagination(z.looseObject({ id: uuid }))
        : z.looseObject({}));
}
