# First release design · أمة الإحسان

Staff record donations and pledges, verify receipts, approve and fund project expenses, record manual settlements, reconcile bank activity, and review leave requests. One legal entity, EGP, and Africa/Cairo are in scope. A treasury is a physical cashbox or bank account. A fund governs permitted use. A project records the beneficiary activity. A campaign records how funds were raised. A receipt allocation is the original distribution of a receipt across funds. A reservation commits available funding without moving treasury cash.

## Workflows

```mermaid
flowchart LR
  P[Optional pledge] --> C[Collection and receipt split]
  C --> D[Draft with donor instructions and evidence]
  D --> S[Submit to Finance]
  S --> R[Return with reason]
  R --> D
  S --> V[Confirm in open period]
  V --> J[Receipt journal and available funding]
```

```mermaid
flowchart LR
  D[Expense draft and evidence] --> S[Submit]
  S --> A[Scoped approver within limit]
  A --> R[Return or reject with reason]
  R --> D
  A --> F[Finance reserves eligible funds]
  F --> I[Register one manual payment intent]
  I --> U[Investigate uncertain outcome]
  U --> X[Confirm debit or document no debit]
  I --> X
  X --> P[Post settled payment]
  P --> F
  F --> C[Cancel and release unused reservations]
```

```mermaid
flowchart LR
  S[Enter bank statement line] --> M[Review open bank movements]
  M --> B{Same bank and signed amount?}
  B -->|Yes| L[Match once and audit]
  B -->|No| D[Leave unmatched and review difference]
```

```mermaid
erDiagram
  DEPARTMENT ||--o{ EMPLOYEE : employs
  EMPLOYEE o|--o| USER : links
  EMPLOYEE o|--o{ EMPLOYEE : manages
  EMPLOYEE ||--o{ LEAVE_REQUEST : submits
  USER ||--o{ SESSION : authenticates
  DEPARTMENT ||--o{ PROJECT : owns
  PROJECT ||--o{ APPROVAL_RULE : scopes
  DONOR o|--o{ PLEDGE : promises
  CAMPAIGN o|--o{ RECEIPT : raises
  PLEDGE o|--o{ RECEIPT : collects
  RECEIPT ||--|{ RECEIPT_ALLOCATION : splits
  FUND ||--o{ RECEIPT_ALLOCATION : receives
  PROJECT ||--o{ EXPENSE : incurs
  EXPENSE ||--|{ EXPENSE_LINE : details
  EXPENSE ||--o{ RESERVATION : commits
  RECEIPT_ALLOCATION o|--o{ RESERVATION : specifically_funds
  FUND ||--o{ RESERVATION : funds
  EXPENSE ||--o{ PAYMENT : settles
  PAYMENT ||--|{ PAYMENT_USE : consumes
  RESERVATION ||--o{ PAYMENT_USE : applied
  PERIOD ||--o{ JOURNAL : contains
  JOURNAL ||--|{ JOURNAL_LINE : balances
  ACCOUNT ||--o{ JOURNAL_LINE : classifies
  TREASURY o|--o{ JOURNAL_LINE : identifies
  JOURNAL_LINE o|--o| STATEMENT_LINE : reconciles
```

## Ownership and authority

Identity owns users, sessions and authentication limits. Organization owns departments, projects and fund eligibility. Fundraising owns donors, campaigns, pledges and receipt preparation. Operations owns expense preparation. Approvals owns eligible approver assignments and decisions. Finance owns treasuries, accounting periods, reservations, payments, transfers, statements and the journal. HR owns staff and leave. Documents owns private file storage. Audit owns append-only business events. Reporting reads authoritative movements with the same access scopes as their sources.

| Role | Capability and scope |
| --- | --- |
| System administrator | User provisioning and revocation, organization and approval configuration |
| Fundraiser | Fundraising registers and own receipt submissions |
| Accountant | Confirm/return receipts, reserve funding, record and post payments, transfer, reconcile and inspect finance |
| Finance manager | Finance authority, period closing and reversals, approval only when assigned and within limit |
| Operations requester | Expense drafts and submissions for assigned projects, scoped history |
| Project manager | Review expenses for explicitly assigned projects within limit, excluding own requests |
| HR officer | Staff administration and leave oversight |
| Employee | Own employee record and leave, plus leave review for direct reports |
| Director | Aggregate finance summaries only |
| Auditor | Finance records, audit and related evidence, read only |

An employee can exist independently of a user. Review of leave follows the direct manager. Organization, project and workflow authority are enforced at the API, including direct object access and attachments. Finance viewing is institution-wide. Project access never grants HR access.

## Financial invariants and acceptance examples

- Decimal strings with up to two fractional digits at the API and numeric(16,2) in PostgreSQL. Accounting dates are explicit. Audit and system timestamps are stored consistently and rendered in Cairo.
- Confirmed receipt splits must sum to the total. Only effective postings count. Education receives 7,000 and general receives 3,000 on a 10,000 receipt. Reserving 5,500 leaves 1,500 available in education. Payments of 2,000 and 3,500 produce remaining reservations of 3,500 and 0 and paid totals of 2,000 and 5,500. Education availability stays 1,500 and general remains 3,000.
- Fund availability is received minus net paid minus unused reservations. Treasury balances are posted debits minus credits on treasury lines. A transfer posts debit destination and credit source with no donation income. Net paid and unused reservation account for reversals. A cancellation releases the unused portion.
- A specifically assigned source records its receipt allocation. Pooled reservations use only pooled contributions within an eligible fund and expose the fund as the source. A specific allocation remains distinct from a pooled contribution.
- Finance work is serialized in PostgreSQL with a transaction-level advisory lock covering financial mutations and period closure. Each financial write, its journal and audit commit together, with scoped idempotency keys and stable request fingerprints. Document numbers use database sequences. Database checks reject invalid amount shapes and deferred journal checks enforce balance.
- A posted journal stays visible. A linked reversal uses an open accounting date and offsets its lines. Receipt reversals require unused allocations. Payment reversals restore reserved capacity, subject to cancellation and reconciliation safeguards. Matched treasury movements must first be unmatched.
- Approved purpose, amount and funding remain locked while funds are committed or money has been paid. A change request releases unused funding atomically and sends the record back for draft revision and fresh approval. Cancellation and reapproval are blocked while a payment outcome is unresolved.
- A pending or uncertain manual payment blocks another intent on that expense. Finance records verifiable evidence of settlement or an explicit no-debit investigation outcome before retrying.

## Architecture decisions

Express owns REST, sessions, authorization and transactions so browser and integration clients share the same controls. Next.js App Router owns the Arabic RTL presentation and forwards same-origin API traffic. PostgreSQL supplies exact decimal arithmetic, constraints, sequences and reliable posting transactions. Prisma models relations and migrations, with parameterized SQL for locks and deployment-managed SQL for integrity. A modular monolith keeps audit, allocation and ledger changes in one transaction and leaves clear ownership for future extraction.

## Demonstration policy and open decisions

Seeded approval limits, funding modes, chart of accounts, posting mappings, and project restrictions are demonstration policy requiring Finance sign-off. Initial receipt posting debits treasury and credits donations. Expense settlement debits project expense and credits treasury. Transfers use balance-sheet accounts. Confirm statutory account codes, reporting periods, approval thresholds, cash handling, donor instruction vocabulary, retention, role assignments, and operational segregation before live use. Preserved instructions are reviewed by Finance when verifying receipt splits. The MVP uses cash-basis settlement and manual statement entry with one-to-one matching. Full payroll, attendance devices, inventory, procurement, live bank integrations and donor self-service are separate future modules.

## Branded operations and acceptance extension

`organization.json` owns the official display name. The UI embeds the supplied Foundation artwork, offers scoped print previews through the existing read APIs, and keeps finance queue filters and viewport position for the current browser session. Expense approvers receive only current available amounts from project-eligible funds, with no supplier or donor data added to that view. Approval does not move money. Fund reports include paginated reservation records and journal drill-downs with amounts attributable to the selected fund, treasury, or transaction type. The underlying ledger, database identifiers, and storage paths retain their existing structure.

See [brand identity](brand/identity.ar.md), [staff workflows](users/user-roles-and-workflows.ar.md), and [acceptance evidence](qa/erp-acceptance.ar.md).
