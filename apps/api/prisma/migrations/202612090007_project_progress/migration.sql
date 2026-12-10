-- CreateEnum
CREATE TYPE "CaseFollowupKind" AS ENUM ('CALL', 'VISIT', 'DOCUMENTS', 'OUTCOME');

-- CreateEnum
CREATE TYPE "StageState" AS ENUM ('NOT_STARTED', 'IN_PROGRESS', 'BLOCKED', 'COMPLETED');

-- CreateEnum
CREATE TYPE "ProgressCondition" AS ENUM ('NORMAL', 'WAITING_FUNDING');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "RecordKind" ADD VALUE 'CASE_FOLLOWUP';
ALTER TYPE "RecordKind" ADD VALUE 'PROJECT_STAGE';
ALTER TYPE "RecordKind" ADD VALUE 'PROJECT_UPDATE';
ALTER TYPE "RecordKind" ADD VALUE 'SERVICE_TYPE';

-- DropIndex
DROP INDEX "ReceiptAllocation_receiptId_fundId_pooled_key";

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "code" TEXT,
ADD COLUMN     "draft" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "location" TEXT;

-- AlterTable
ALTER TABLE "ReceiptAllocation" ADD COLUMN     "projectId" TEXT;

-- AlterTable
ALTER TABLE "CaseDelivery" ADD COLUMN     "serviceTypeId" TEXT;

-- AlterTable
ALTER TABLE "CaseFollowup" ADD COLUMN     "kind" "CaseFollowupKind" NOT NULL DEFAULT 'OUTCOME',
ADD COLUMN     "nextOn" DATE,
ADD COLUMN     "nextOwnerId" TEXT,
ADD COLUMN     "nextStep" TEXT,
ADD COLUMN     "recordedAt" TIMESTAMPTZ(3) DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "summary" TEXT;

-- CreateTable
CREATE TABLE "ProjectStage" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "state" "StageState" NOT NULL DEFAULT 'NOT_STARTED',
    "ownerId" TEXT,
    "expectedOn" DATE,
    "startedOn" DATE,
    "finishedOn" DATE,
    "blocker" TEXT,
    "nextStep" TEXT,
    "version" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ProjectStage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectUpdate" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "stageId" TEXT,
    "recordedById" TEXT NOT NULL,
    "happenedOn" DATE NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "summary" TEXT NOT NULL,
    "nextStep" TEXT,
    "dueOn" DATE,
    "condition" "ProgressCondition" NOT NULL DEFAULT 'NORMAL',
    "reason" TEXT,

    CONSTRAINT "ProjectUpdate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ServiceType" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "ServiceType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ServiceProject" (
    "serviceTypeId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,

    CONSTRAINT "ServiceProject_pkey" PRIMARY KEY ("serviceTypeId","projectId")
);

-- CreateTable
CREATE TABLE "ServiceProgram" (
    "serviceTypeId" TEXT NOT NULL,
    "programId" TEXT NOT NULL,

    CONSTRAINT "ServiceProgram_pkey" PRIMARY KEY ("serviceTypeId","programId")
);

-- CreateIndex
CREATE INDEX "ProjectStage_projectId_state_expectedOn_idx" ON "ProjectStage"("projectId", "state", "expectedOn");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectStage_projectId_position_key" ON "ProjectStage"("projectId", "position");

-- CreateIndex
CREATE INDEX "ProjectUpdate_projectId_happenedOn_createdAt_idx" ON "ProjectUpdate"("projectId", "happenedOn", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ServiceType_name_key" ON "ServiceType"("name");

-- CreateIndex
CREATE INDEX "ServiceProject_projectId_idx" ON "ServiceProject"("projectId");

-- CreateIndex
CREATE INDEX "ServiceProgram_programId_idx" ON "ServiceProgram"("programId");

-- CreateIndex
CREATE UNIQUE INDEX "Project_code_key" ON "Project"("code");

-- CreateIndex
CREATE INDEX "ReceiptAllocation_projectId_idx" ON "ReceiptAllocation"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "ReceiptAllocation_receiptId_fundId_pooled_projectId_key" ON "ReceiptAllocation"("receiptId", "fundId", "pooled", "projectId");

-- AddForeignKey
ALTER TABLE "ReceiptAllocation" ADD CONSTRAINT "ReceiptAllocation_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaseDelivery" ADD CONSTRAINT "CaseDelivery_serviceTypeId_fkey" FOREIGN KEY ("serviceTypeId") REFERENCES "ServiceType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaseFollowup" ADD CONSTRAINT "CaseFollowup_nextOwnerId_fkey" FOREIGN KEY ("nextOwnerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectStage" ADD CONSTRAINT "ProjectStage_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectStage" ADD CONSTRAINT "ProjectStage_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectUpdate" ADD CONSTRAINT "ProjectUpdate_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectUpdate" ADD CONSTRAINT "ProjectUpdate_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "ProjectStage"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectUpdate" ADD CONSTRAINT "ProjectUpdate_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceProject" ADD CONSTRAINT "ServiceProject_serviceTypeId_fkey" FOREIGN KEY ("serviceTypeId") REFERENCES "ServiceType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceProject" ADD CONSTRAINT "ServiceProject_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceProgram" ADD CONSTRAINT "ServiceProgram_serviceTypeId_fkey" FOREIGN KEY ("serviceTypeId") REFERENCES "ServiceType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceProgram" ADD CONSTRAINT "ServiceProgram_programId_fkey" FOREIGN KEY ("programId") REFERENCES "Program"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Keep the original duplicate protection for allocations without an explicit project.
CREATE UNIQUE INDEX "receipt_allocation_untargeted_key"
  ON "ReceiptAllocation" ("receiptId", "fundId", "pooled") WHERE "projectId" IS NULL;
ALTER TABLE "ReceiptAllocation" ADD CONSTRAINT "receipt_project_allocation_direct"
  CHECK ("projectId" IS NULL OR NOT "pooled");

CREATE FUNCTION project_reservation_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "ReceiptAllocation" a JOIN "Expense" e ON e.id = NEW."expenseId"
    WHERE a.id = NEW."allocationId" AND a."projectId" IS NOT NULL AND a."projectId" <> e."projectId"
  ) THEN RAISE EXCEPTION 'Targeted allocation belongs to another project'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER reservation_target_project BEFORE INSERT OR UPDATE ON "Reservation"
  FOR EACH ROW EXECUTE FUNCTION project_reservation_guard();

-- Recover existing follow-up recording times from their immutable events.
UPDATE "CaseFollowup" f SET "recordedAt" = (
  SELECT min(a."createdAt") FROM "AuditEvent" a
  WHERE a."recordId" = f."caseId" AND a.action = 'CASE_FOLLOWUP_RECORDED' AND a.data->>'followupId' = f.id
);
