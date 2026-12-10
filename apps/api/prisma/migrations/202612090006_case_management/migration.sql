-- CreateEnum
CREATE TYPE "CaseKind" AS ENUM ('INDIVIDUAL', 'HOUSEHOLD');

-- CreateEnum
CREATE TYPE "CaseState" AS ENUM ('DRAFT', 'OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "CasePriority" AS ENUM ('LOW', 'NORMAL', 'HIGH', 'URGENT');

-- CreateEnum
CREATE TYPE "ReferralState" AS ENUM ('PENDING', 'ACCEPTED', 'RETURNED', 'DELIVERED', 'TRANSITIONED');

-- CreateEnum
CREATE TYPE "FollowupOutcome" AS ENUM ('MONITORING', 'EMPLOYED', 'SELF_EMPLOYED', 'COMMUNITY_PARTICIPATION');

-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'CASE_MANAGER';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "RecordKind" ADD VALUE 'CASE_FILE';
ALTER TYPE "RecordKind" ADD VALUE 'CASE_REFERRAL';
ALTER TYPE "RecordKind" ADD VALUE 'CASE_REPORT';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "organizationUnitId" TEXT;

-- AlterTable
ALTER TABLE "Department" ADD COLUMN     "organizationUnitId" TEXT;

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "programFieldId" TEXT;

-- CreateTable
CREATE TABLE "OrganizationUnit" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "parentId" TEXT,

    CONSTRAINT "OrganizationUnit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Program" (
    "id" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,

    CONSTRAINT "Program_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProgramField" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "programId" TEXT NOT NULL,

    CONSTRAINT "ProgramField_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CaseAccess" (
    "userId" TEXT NOT NULL,
    "notes" BOOLEAN NOT NULL DEFAULT false,
    "attachments" BOOLEAN NOT NULL DEFAULT false,
    "exportPersonal" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "CaseAccess_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "BeneficiaryHousehold" (
    "id" TEXT NOT NULL,

    CONSTRAINT "BeneficiaryHousehold_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BeneficiaryPerson" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "householdId" TEXT,

    CONSTRAINT "BeneficiaryPerson_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CaseFile" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "kind" "CaseKind" NOT NULL,
    "status" "CaseState" NOT NULL DEFAULT 'DRAFT',
    "title" TEXT NOT NULL,
    "region" TEXT NOT NULL,
    "contact" TEXT,
    "researchedOn" DATE,
    "researcherId" TEXT,
    "needs" TEXT,
    "priority" "CasePriority" NOT NULL DEFAULT 'NORMAL',
    "priorityReason" TEXT,
    "sensitiveNotes" TEXT,
    "plan" TEXT,
    "nextStep" TEXT,
    "nextOn" DATE,
    "householdId" TEXT,
    "assigneeId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CaseFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CaseMember" (
    "caseId" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "relationship" TEXT,

    CONSTRAINT "CaseMember_pkey" PRIMARY KEY ("caseId","personId")
);

-- CreateTable
CREATE TABLE "CaseReferral" (
    "id" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "personId" TEXT,
    "projectId" TEXT NOT NULL,
    "fieldId" TEXT NOT NULL,
    "followById" TEXT NOT NULL,
    "referredOn" DATE NOT NULL,
    "dueOn" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "instructions" TEXT,
    "state" "ReferralState" NOT NULL DEFAULT 'PENDING',
    "returnReason" TEXT,
    "previousId" TEXT,
    "previousResult" TEXT,

    CONSTRAINT "CaseReferral_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CaseDelivery" (
    "id" TEXT NOT NULL,
    "referralId" TEXT NOT NULL,
    "personId" TEXT,
    "deliveredOn" DATE NOT NULL,
    "service" TEXT NOT NULL,
    "quantity" DECIMAL(16,2) NOT NULL,
    "unit" TEXT NOT NULL,
    "result" TEXT NOT NULL,
    "expenseId" TEXT,
    "evidenceId" TEXT,
    "recordedById" TEXT NOT NULL,

    CONSTRAINT "CaseDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CaseFollowup" (
    "id" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "referralId" TEXT,
    "happenedOn" DATE NOT NULL,
    "outcome" "FollowupOutcome" NOT NULL,
    "result" TEXT NOT NULL,
    "evidence" TEXT,
    "recordedById" TEXT NOT NULL,

    CONSTRAINT "CaseFollowup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CommunityEstimate" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "fieldId" TEXT NOT NULL,
    "region" TEXT NOT NULL,
    "periodFrom" DATE NOT NULL,
    "periodTo" DATE NOT NULL,
    "people" INTEGER NOT NULL,
    "source" TEXT NOT NULL,
    "recordedById" TEXT NOT NULL,

    CONSTRAINT "CommunityEstimate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OrganizationUnit_parentId_idx" ON "OrganizationUnit"("parentId");

-- CreateIndex
CREATE UNIQUE INDEX "Program_unitId_key" ON "Program"("unitId");

-- CreateIndex
CREATE INDEX "ProgramField_programId_idx" ON "ProgramField"("programId");

-- CreateIndex
CREATE UNIQUE INDEX "CaseFile_code_key" ON "CaseFile"("code");

-- CreateIndex
CREATE INDEX "CaseFile_assigneeId_status_idx" ON "CaseFile"("assigneeId", "status");

-- CreateIndex
CREATE INDEX "CaseFile_createdAt_idx" ON "CaseFile"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CaseReferral_previousId_key" ON "CaseReferral"("previousId");

-- CreateIndex
CREATE INDEX "CaseReferral_caseId_referredOn_idx" ON "CaseReferral"("caseId", "referredOn");

-- CreateIndex
CREATE INDEX "CaseReferral_projectId_state_dueOn_idx" ON "CaseReferral"("projectId", "state", "dueOn");

-- CreateIndex
CREATE INDEX "CaseDelivery_deliveredOn_idx" ON "CaseDelivery"("deliveredOn");

-- CreateIndex
CREATE INDEX "CaseDelivery_referralId_personId_deliveredOn_idx" ON "CaseDelivery"("referralId", "personId", "deliveredOn");

-- CreateIndex
CREATE INDEX "CaseFollowup_caseId_happenedOn_idx" ON "CaseFollowup"("caseId", "happenedOn");

-- CreateIndex
CREATE INDEX "CaseFollowup_referralId_outcome_idx" ON "CaseFollowup"("referralId", "outcome");

-- CreateIndex
CREATE INDEX "CommunityEstimate_periodFrom_periodTo_idx" ON "CommunityEstimate"("periodFrom", "periodTo");

-- CreateIndex
CREATE UNIQUE INDEX "CommunityEstimate_projectId_periodFrom_periodTo_key" ON "CommunityEstimate"("projectId", "periodFrom", "periodTo");

-- CreateIndex
CREATE INDEX "Project_programFieldId_idx" ON "Project"("programFieldId");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_organizationUnitId_fkey" FOREIGN KEY ("organizationUnitId") REFERENCES "OrganizationUnit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Department" ADD CONSTRAINT "Department_organizationUnitId_fkey" FOREIGN KEY ("organizationUnitId") REFERENCES "OrganizationUnit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_programFieldId_fkey" FOREIGN KEY ("programFieldId") REFERENCES "ProgramField"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationUnit" ADD CONSTRAINT "OrganizationUnit_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "OrganizationUnit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Program" ADD CONSTRAINT "Program_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "OrganizationUnit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProgramField" ADD CONSTRAINT "ProgramField_programId_fkey" FOREIGN KEY ("programId") REFERENCES "Program"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaseAccess" ADD CONSTRAINT "CaseAccess_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BeneficiaryPerson" ADD CONSTRAINT "BeneficiaryPerson_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "BeneficiaryHousehold"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaseFile" ADD CONSTRAINT "CaseFile_researcherId_fkey" FOREIGN KEY ("researcherId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaseFile" ADD CONSTRAINT "CaseFile_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "BeneficiaryHousehold"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaseFile" ADD CONSTRAINT "CaseFile_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaseFile" ADD CONSTRAINT "CaseFile_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaseMember" ADD CONSTRAINT "CaseMember_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "CaseFile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaseMember" ADD CONSTRAINT "CaseMember_personId_fkey" FOREIGN KEY ("personId") REFERENCES "BeneficiaryPerson"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaseReferral" ADD CONSTRAINT "CaseReferral_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "CaseFile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaseReferral" ADD CONSTRAINT "CaseReferral_caseId_personId_fkey" FOREIGN KEY ("caseId", "personId") REFERENCES "CaseMember"("caseId", "personId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaseReferral" ADD CONSTRAINT "CaseReferral_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaseReferral" ADD CONSTRAINT "CaseReferral_fieldId_fkey" FOREIGN KEY ("fieldId") REFERENCES "ProgramField"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaseReferral" ADD CONSTRAINT "CaseReferral_followById_fkey" FOREIGN KEY ("followById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaseReferral" ADD CONSTRAINT "CaseReferral_previousId_fkey" FOREIGN KEY ("previousId") REFERENCES "CaseReferral"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaseDelivery" ADD CONSTRAINT "CaseDelivery_referralId_fkey" FOREIGN KEY ("referralId") REFERENCES "CaseReferral"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaseDelivery" ADD CONSTRAINT "CaseDelivery_personId_fkey" FOREIGN KEY ("personId") REFERENCES "BeneficiaryPerson"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaseDelivery" ADD CONSTRAINT "CaseDelivery_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "Expense"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaseDelivery" ADD CONSTRAINT "CaseDelivery_evidenceId_fkey" FOREIGN KEY ("evidenceId") REFERENCES "Attachment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaseDelivery" ADD CONSTRAINT "CaseDelivery_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaseFollowup" ADD CONSTRAINT "CaseFollowup_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "CaseFile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaseFollowup" ADD CONSTRAINT "CaseFollowup_referralId_fkey" FOREIGN KEY ("referralId") REFERENCES "CaseReferral"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaseFollowup" ADD CONSTRAINT "CaseFollowup_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommunityEstimate" ADD CONSTRAINT "CommunityEstimate_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommunityEstimate" ADD CONSTRAINT "CommunityEstimate_fieldId_fkey" FOREIGN KEY ("fieldId") REFERENCES "ProgramField"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommunityEstimate" ADD CONSTRAINT "CommunityEstimate_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Case numbers are generated independently of financial document sequences.
CREATE SEQUENCE "case_public_number" START WITH 2;
CREATE FUNCTION next_case_code() RETURNS text LANGUAGE sql VOLATILE AS $$
  SELECT 'CASE-' || to_char(CURRENT_TIMESTAMP AT TIME ZONE 'Africa/Cairo', 'YYYY')
    || '-' || lpad(n, greatest(6, length(n)), '0')
  FROM (SELECT nextval('case_public_number')::text AS n) AS sequence_value
$$;
ALTER TABLE "CaseFile" ALTER COLUMN "code" SET DEFAULT next_case_code();
ALTER TABLE "CaseFile" ADD CONSTRAINT "case_household_kind" CHECK (("kind" = 'HOUSEHOLD') = ("householdId" IS NOT NULL));
ALTER TABLE "CaseDelivery" ADD CONSTRAINT "case_delivery_positive" CHECK ("quantity" > 0);
ALTER TABLE "CaseReferral" ADD CONSTRAINT "case_referral_period" CHECK ("dueOn" >= "referredOn");
ALTER TABLE "CommunityEstimate" ADD CONSTRAINT "community_estimate_valid" CHECK ("people" > 0 AND "periodFrom" <= "periodTo");

INSERT INTO "OrganizationUnit" ("id", "name", "parentId") VALUES
  ('board', 'مجلس الأمناء', NULL),
  ('committees', 'لجان مجلس الأمناء', 'board'),
  ('executive-committee', 'اللجنة التنفيذية', 'committees'),
  ('risk', 'لجنة التدقيق الداخلي والمخاطر', 'committees'),
  ('sharia', 'لجنة الرقابة الشرعية', 'committees'),
  ('governance', 'لجنة الحوكمة والامتثال', 'committees'),
  ('waqf-committee', 'لجنة الوقف والاستثمار', 'committees'),
  ('executive', 'المدير التنفيذي', 'board'),
  ('planning', 'مكتب التخطيط وقياس الأثر', 'executive'),
  ('quality', 'مكتب الجودة والتميز المؤسسي', 'executive'),
  ('executive-sustainability', 'مكتب الاستدامة', 'executive'),
  ('legal', 'مكتب الشؤون القانونية', 'executive'),
  ('operations', 'قطاع العمليات', 'executive'),
  ('finance', 'قطاع المالية', 'executive'),
  ('fundraising', 'قطاع تنمية الموارد', 'executive'),
  ('administration', 'قطاع الإدارية', 'executive'),
  ('technology', 'قطاع المعلومات التقنية', 'executive'),
  ('endowment', 'قطاع الاستدامة والاستثمار الوقفي', 'executive'),
  ('hr', 'إدارة الموارد البشرية', 'administration'),
  ('logistics', 'إدارة الخدمات والدعم اللوجستي', 'administration'),
  ('technology-projects', 'مكتب إدارة المشاريع التقنية', 'technology'),
  ('technical-operations', 'إدارة العمليات التقنية', 'technology'),
  ('cybersecurity', 'إدارة الأمن السيبراني', 'technology'),
  ('enterprise-applications', 'إدارة التطبيقات المؤسسية', 'technology'),
  ('accounts', 'إدارة الحسابات', 'finance'),
  ('internal-audit', 'إدارة المراجعة الداخلية', 'finance'),
  ('budget', 'إدارة الموازنة والتحليل المالي', 'finance'),
  ('procurement', 'إدارة المشتريات والمخازن', 'finance'),
  ('donor-affairs', 'إدارة شؤون المتبرعين', 'fundraising'),
  ('marketing', 'إدارة العلاقات العامة والإعلام والتسويق', 'fundraising'),
  ('volunteering', 'إدارة التطوع', 'fundraising'),
  ('waqf-assets', 'إدارة الأصول الوقفية', 'endowment'),
  ('investment', 'إدارة الاستثمار', 'endowment'),
  ('waqf-development', 'إدارة تطوير الأوقاف', 'endowment'),
  ('cases', 'إدارة الحالات', 'operations'),
  ('operations-evaluation', 'مكتب الرقابة والتقييم', 'operations'),
  ('engineering', 'المكتب الهندسي', 'operations'),
  ('relief', 'برنامج الدعم الغذائي والإنساني', 'operations'),
  ('health', 'برنامج الصحة', 'operations'),
  ('education', 'برنامج التعليم', 'operations'),
  ('empowerment', 'برنامج التمكين الاقتصادي', 'operations'),
  ('community', 'برنامج التنمية المجتمعية', 'operations');
INSERT INTO "Program" ("id", "unitId") VALUES
  ('relief', 'relief'),
  ('health', 'health'),
  ('education', 'education'),
  ('empowerment', 'empowerment'),
  ('community', 'community');
INSERT INTO "ProgramField" ("id", "name", "programId") VALUES
  ('relief-aid', 'المساعدات الإنسانية', 'relief'),
  ('relief-kitchen', 'المطبخ', 'relief'),
  ('relief-water', 'المياه والآبار', 'relief'),
  ('relief-housing', 'السكن والأسقف', 'relief'),
  ('relief-clothing', 'ملابس / كساء', 'relief'),
  ('relief-emergency', 'فريق الإغاثة وكوارث', 'relief'),
  ('health-support', 'الدعم الطبي', 'health'),
  ('health-convoys', 'القوافل الطبية', 'health'),
  ('health-awareness', 'التوعية الصحية', 'health'),
  ('health-diagnosis', 'مراكز التشخيص', 'health'),
  ('health-incubators', 'الحضانات الطبية', 'health'),
  ('health-dialysis', 'مراكز الغسيل الكلوي', 'health'),
  ('health-critical', 'الرعاية الحرجة', 'health'),
  ('health-hospital', 'مستشفى إحسان', 'health'),
  ('health-devices', 'الأجهزة التعويضية', 'health'),
  ('education-support', 'الدعم التعليمي', 'education'),
  ('education-academy', 'أكاديمية إحسان', 'education'),
  ('education-nurseries', 'الحضانات التربوية', 'education'),
  ('education-literacy', 'محو الأمية وتعليم الكبار', 'education'),
  ('education-quran', 'دور تحفيظ قرآن', 'education'),
  ('education-youth', 'التربية وتنمية النشء', 'education'),
  ('education-schools', 'المدارس والمؤسسات التعليمية', 'education'),
  ('empowerment-loans', 'القروض الحسنة', 'empowerment'),
  ('empowerment-employment', 'التأهيل والتوظيف', 'empowerment'),
  ('empowerment-enterprise', 'ريادة الأعمال', 'empowerment'),
  ('empowerment-micro', 'دعم المشاريع متناهية الصغر', 'empowerment'),
  ('community-family', 'بناء الأسرة وتيسير الزواج', 'community'),
  ('community-local', 'تنمية المناطق والمجتمعات المحلية', 'community'),
  ('community-facilities', 'إعمار المساجد والمرافق المجتمعية', 'community'),
  ('community-inclusion', 'الرعاية والدمج المجتمعي', 'community'),
  ('community-refugees', 'دعم ودمج اللاجئين', 'community'),
  ('community-environment', 'الاستدامة البيئية', 'community'),
  ('community-civil', 'تطوير وتمكين المجتمع المدني', 'community');

UPDATE "Department" AS d SET "organizationUnitId" = map.unit
FROM (VALUES ('الإدارة التنفيذية','executive'), ('تنمية الموارد','fundraising'), ('المالية','finance'),
  ('الموارد البشرية','hr'), ('العمليات','operations'), ('العمليات والبرامج','operations'),
  ('البرامج المجتمعية','community')) AS map(name, unit)
WHERE d.name = map.name AND d."organizationUnitId" IS NULL;

ALTER TABLE "Project" ADD COLUMN "caseLeadId" TEXT;
ALTER TABLE "Project" ADD CONSTRAINT "Project_caseLeadId_fkey" FOREIGN KEY ("caseLeadId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
