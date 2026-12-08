# Release progress

- [x] Define release scope, workflow rules, role boundaries, and architecture.
- [x] Connect Arabic UI and Express API for login, collection, confirmation, expense approval, reservation, partial payment, and traceability.
- [x] Complete fundraising registers, internal transfer and reconciliation, period closing and reversals, reports, HR and organization administration, and private documents.
- [x] Deliver the generated OpenAPI contract, Arabic setup and scenario instructions, environment reference, and deployment checklist.
- [x] Verify PostgreSQL acceptance with concurrent reservations, idempotency, reversals, permission failures, and posting rollback.
- [x] Verify the staff journey, manual bank matching, and direct-manager leave review in Chromium.
- [x] Verify local startup, restart, missing reminder behavior, credential rotation, safe shutdown, and the production configuration guard in isolation.
- [x] Verify lint, strict type checking, production builds, ignored credential files, and PostgreSQL backup and restore in isolation.

Finance approval of the posting policy, chart, restrictions, and limits is a deployment decision. The local example uses manual settlement and statement matching; there is no live bank integration.
