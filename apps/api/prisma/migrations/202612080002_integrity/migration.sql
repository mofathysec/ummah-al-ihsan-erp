ALTER TABLE "Pledge" ADD CHECK (amount > 0);
ALTER TABLE "Receipt" ADD CHECK (amount > 0 AND reference <> '');
ALTER TABLE "ReceiptAllocation" ADD CHECK (amount > 0);
ALTER TABLE "Expense" ADD CHECK (amount > 0);
ALTER TABLE "ExpenseLine" ADD CHECK (amount > 0);
ALTER TABLE "Reservation" ADD CHECK (amount > 0 AND released >= 0 AND released <= amount);
ALTER TABLE "Payment" ADD CHECK (amount > 0 AND ((status IN ('POSTED','REVERSED')) = (reference IS NOT NULL AND date IS NOT NULL)));
ALTER TABLE "PaymentUse" ADD CHECK (amount > 0);
ALTER TABLE "Transfer" ADD CHECK (amount > 0 AND "fromId" <> "toId");
ALTER TABLE "Statement" ADD CHECK (amount <> 0);
ALTER TABLE "ApprovalRule" ADD CHECK ("limit" > 0 AND num_nonnulls("projectId", "departmentId") = 1);
ALTER TABLE "LeaveRequest" ADD CHECK ("start" <= "end");
ALTER TABLE "Employee" ADD CHECK (id <> "managerId");
ALTER TABLE "Period" ADD CHECK ("start" <= "end");
ALTER TABLE "Period" ADD CONSTRAINT "period_no_overlap" EXCLUDE USING gist (daterange("start", "end", '[]') WITH &&);
ALTER TABLE "JournalLine" ADD CHECK ((debit > 0 AND credit = 0) OR (credit > 0 AND debit = 0));
ALTER TABLE "Journal" ADD CHECK (
  num_nonnulls("receiptId","paymentId","transferId","reversesId") = 1
  AND CASE kind WHEN 'RECEIPT' THEN "receiptId" IS NOT NULL WHEN 'PAYMENT' THEN "paymentId" IS NOT NULL
  WHEN 'TRANSFER' THEN "transferId" IS NOT NULL ELSE "reversesId" IS NOT NULL AND nullif(reason, '') IS NOT NULL END
);
CREATE UNIQUE INDEX "payment_one_unresolved_per_expense" ON "Payment" ("expenseId") WHERE status IN ('PENDING','UNCERTAIN');
CREATE UNIQUE INDEX "payment_reference_per_treasury" ON "Payment" ("treasuryId", lower(reference)) WHERE reference IS NOT NULL;
CREATE UNIQUE INDEX "transfer_reference_per_pair" ON "Transfer" ("fromId", "toId", lower(reference));

CREATE FUNCTION deny_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'This record is append only';
END $$;
CREATE TRIGGER journal_immutable BEFORE UPDATE OR DELETE ON "Journal" FOR EACH ROW EXECUTE FUNCTION deny_mutation();
CREATE TRIGGER journal_line_immutable BEFORE UPDATE OR DELETE ON "JournalLine" FOR EACH ROW EXECUTE FUNCTION deny_mutation();
CREATE TRIGGER audit_immutable BEFORE UPDATE OR DELETE ON "AuditEvent" FOR EACH ROW EXECUTE FUNCTION deny_mutation();

CREATE FUNCTION journal_open_period() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "Period" WHERE id = NEW."periodId" AND NEW.date BETWEEN "start" AND "end"
      AND "closedAt" IS NULL FOR SHARE
  ) THEN
    RAISE EXCEPTION 'Journal date requires an open period';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER journal_period BEFORE INSERT ON "Journal" FOR EACH ROW EXECUTE FUNCTION journal_open_period();

CREATE FUNCTION protect_period() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Periods are retained'; END IF;
  IF OLD."closedAt" IS NOT NULL OR NEW."closedAt" IS NULL
    OR (to_jsonb(NEW) - 'closedAt') IS DISTINCT FROM (to_jsonb(OLD) - 'closedAt') THEN
    RAISE EXCEPTION 'Periods can only be closed once';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER period_only_close BEFORE UPDATE OR DELETE ON "Period" FOR EACH ROW EXECUTE FUNCTION protect_period();

CREATE FUNCTION journal_new_line() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "Journal" WHERE id = NEW."journalId" AND xmin = pg_current_xact_id()::xid) THEN
    RAISE EXCEPTION 'A posted journal cannot receive additional lines';
  END IF;
  IF NEW."treasuryId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "Treasury" WHERE id = NEW."treasuryId" AND "accountId" = NEW."accountId"
  ) THEN RAISE EXCEPTION 'Treasury account mapping mismatch'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER journal_line_new BEFORE INSERT ON "JournalLine" FOR EACH ROW EXECUTE FUNCTION journal_new_line();

CREATE FUNCTION journal_balanced() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  total_debit numeric;
  total_credit numeric;
BEGIN
  SELECT coalesce(sum(debit), 0), coalesce(sum(credit), 0)
    INTO total_debit, total_credit FROM "JournalLine" WHERE "journalId" = NEW.id;
  IF total_debit = 0 OR total_debit <> total_credit THEN RAISE EXCEPTION 'Unbalanced journal'; END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER journal_balance_check AFTER INSERT ON "Journal" DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION journal_balanced();

CREATE FUNCTION receipt_retained() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Receipts are retained'; END IF;
  IF OLD.status IN ('CONFIRMED', 'REVERSED')
    AND (OLD.status <> 'CONFIRMED' OR NEW.status <> 'REVERSED'
      OR (to_jsonb(NEW) - 'status') IS DISTINCT FROM (to_jsonb(OLD) - 'status')) THEN
    RAISE EXCEPTION 'Posted receipts can only be reversed';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER receipt_protected BEFORE UPDATE OR DELETE ON "Receipt" FOR EACH ROW EXECUTE FUNCTION receipt_retained();

CREATE FUNCTION receipt_allocation_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD."receiptId" IS DISTINCT FROM NEW."receiptId" THEN RAISE EXCEPTION 'Allocation cannot change parent'; END IF;
  IF EXISTS (SELECT 1 FROM "Receipt" WHERE id = coalesce(NEW."receiptId", OLD."receiptId") AND status NOT IN ('DRAFT','RETURNED')) THEN
    RAISE EXCEPTION 'Allocations of submitted receipts are retained';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER allocation_protected BEFORE INSERT OR UPDATE OR DELETE ON "ReceiptAllocation" FOR EACH ROW EXECUTE FUNCTION receipt_allocation_guard();

CREATE FUNCTION receipt_confirmed_check() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = 'CONFIRMED' AND (
    NOT EXISTS (SELECT 1 FROM "Journal" WHERE "receiptId" = NEW.id AND date = NEW.date)
    OR NEW.amount <> (SELECT coalesce(sum(amount), 0) FROM "ReceiptAllocation" WHERE "receiptId" = NEW.id)
  ) THEN RAISE EXCEPTION 'Receipt settlement or allocation mismatch'; END IF;
  IF NEW.status = 'REVERSED' AND NOT EXISTS (
    SELECT 1 FROM "Journal" original JOIN "Journal" reversal ON reversal."reversesId" = original.id WHERE original."receiptId" = NEW.id
  ) THEN RAISE EXCEPTION 'Receipt reversal journal required'; END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER receipt_confirmed AFTER INSERT OR UPDATE ON "Receipt" DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION receipt_confirmed_check();

CREATE FUNCTION payment_retained() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Payments are retained'; END IF;
  IF OLD.status IN ('VOID', 'POSTED', 'REVERSED')
    AND (OLD.status <> 'POSTED' OR NEW.status <> 'REVERSED'
      OR (to_jsonb(NEW) - 'status') IS DISTINCT FROM (to_jsonb(OLD) - 'status')) THEN
    RAISE EXCEPTION 'Posted payments can only be reversed';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER payment_protected BEFORE UPDATE OR DELETE ON "Payment" FOR EACH ROW EXECUTE FUNCTION payment_retained();

CREATE FUNCTION payment_uses_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "Payment" p JOIN "Reservation" r ON r.id = NEW."reservationId"
    WHERE p.id = NEW."paymentId" AND r."expenseId" = p."expenseId" AND p.xmin = pg_current_xact_id()::xid) THEN
    RAISE EXCEPTION 'Payment use must belong to a new payment and its expense';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER payment_use_new BEFORE INSERT ON "PaymentUse" FOR EACH ROW EXECUTE FUNCTION payment_uses_guard();
CREATE TRIGGER payment_use_immutable BEFORE UPDATE OR DELETE ON "PaymentUse" FOR EACH ROW EXECUTE FUNCTION deny_mutation();

CREATE FUNCTION payment_posted_check() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.amount <> (SELECT coalesce(sum(amount), 0) FROM "PaymentUse" WHERE "paymentId" = NEW.id)
    THEN RAISE EXCEPTION 'Payment distribution mismatch'; END IF;
  IF NEW.status = 'POSTED' AND NOT EXISTS (
    SELECT 1 FROM "Journal" WHERE "paymentId" = NEW.id AND date = NEW.date
  ) THEN RAISE EXCEPTION 'Payment journal required'; END IF;
  IF NEW.status = 'REVERSED' AND NOT EXISTS (
    SELECT 1 FROM "Journal" original JOIN "Journal" reversal ON reversal."reversesId" = original.id WHERE original."paymentId" = NEW.id
  ) THEN RAISE EXCEPTION 'Payment reversal journal required'; END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER payment_consistency AFTER INSERT OR UPDATE ON "Payment" DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION payment_posted_check();
