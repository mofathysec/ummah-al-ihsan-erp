\set ON_ERROR_STOP on
-- Run after migrations as the schema owner. Supply -v runtime_role=ihsan_app.
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO :"runtime_role";
GRANT SELECT ON ALL TABLES IN SCHEMA public TO :"runtime_role";
REVOKE ALL ON TABLE public."_prisma_migrations" FROM :"runtime_role";
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO :"runtime_role";
GRANT INSERT ON
  "User", "Session", "LoginLimit", "Department", "Employee", "Project", "Membership", "ApprovalRule",
  "Donor", "Campaign", "Pledge", "Fund", "FundProject", "Receipt", "ReceiptAllocation", "Expense",
  "ExpenseLine", "Reservation", "Payment", "PaymentUse", "Treasury", "Period", "Journal", "JournalLine",
  "Transfer", "Statement", "LeaveRequest", "Attachment", "AuditEvent", "Idempotency", "CaseAccess", "BeneficiaryHousehold", "BeneficiaryPerson", "CaseFile", "CaseMember",
  "CaseReferral", "CaseDelivery", "CaseFollowup", "CommunityEstimate",
  "ProjectStage", "ProjectUpdate", "ServiceType", "ServiceProject", "ServiceProgram"
  TO :"runtime_role";
GRANT UPDATE ON
  "User", "Session", "LoginLimit", "Department", "Employee", "Project", "ApprovalRule",
  "Donor", "Campaign", "Fund", "Receipt", "Expense", "Reservation", "Payment", "Treasury", "Period",
  "Statement", "LeaveRequest", "CaseAccess", "CaseFile", "CaseReferral", "ProjectStage", "ServiceType"
  TO :"runtime_role";
GRANT DELETE ON "Session", "LoginLimit", "Membership", "ReceiptAllocation", "ExpenseLine" TO :"runtime_role";
