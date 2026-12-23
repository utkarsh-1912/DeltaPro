-- 1. Every tenant row must name its organization. Rows without one are assigned automatically only
--    when there is exactly one organization; otherwise SET NOT NULL below stops the migration.
-- 2. Money becomes DECIMAL(14,2). 3. Rota versions, job records, erasure date.

UPDATE "User" SET "organizationId" = (SELECT "id" FROM "Organization") WHERE "organizationId" IS NULL AND (SELECT count(*) FROM "Organization") = 1;
UPDATE "LeaveBalance" SET "organizationId" = (SELECT "id" FROM "Organization") WHERE "organizationId" IS NULL AND (SELECT count(*) FROM "Organization") = 1;
UPDATE "Team" SET "organizationId" = (SELECT "id" FROM "Organization") WHERE "organizationId" IS NULL AND (SELECT count(*) FROM "Organization") = 1;
UPDATE "TeamMember" SET "organizationId" = (SELECT "id" FROM "Organization") WHERE "organizationId" IS NULL AND (SELECT count(*) FROM "Organization") = 1;
UPDATE "Shift" SET "organizationId" = (SELECT "id" FROM "Organization") WHERE "organizationId" IS NULL AND (SELECT count(*) FROM "Organization") = 1;
UPDATE "Leave" SET "organizationId" = (SELECT "id" FROM "Organization") WHERE "organizationId" IS NULL AND (SELECT count(*) FROM "Organization") = 1;
UPDATE "RotaGeneration" SET "organizationId" = (SELECT "id" FROM "Organization") WHERE "organizationId" IS NULL AND (SELECT count(*) FROM "Organization") = 1;
UPDATE "WeekendRota" SET "organizationId" = (SELECT "id" FROM "Organization") WHERE "organizationId" IS NULL AND (SELECT count(*) FROM "Organization") = 1;
UPDATE "AttendanceLog" SET "organizationId" = (SELECT "id" FROM "Organization") WHERE "organizationId" IS NULL AND (SELECT count(*) FROM "Organization") = 1;
UPDATE "AttendanceRequest" SET "organizationId" = (SELECT "id" FROM "Organization") WHERE "organizationId" IS NULL AND (SELECT count(*) FROM "Organization") = 1;
UPDATE "AttendanceSettings" SET "organizationId" = (SELECT "id" FROM "Organization") WHERE "organizationId" IS NULL AND (SELECT count(*) FROM "Organization") = 1;
UPDATE "Project" SET "organizationId" = (SELECT "id" FROM "Organization") WHERE "organizationId" IS NULL AND (SELECT count(*) FROM "Organization") = 1;
UPDATE "Task" SET "organizationId" = (SELECT "id" FROM "Organization") WHERE "organizationId" IS NULL AND (SELECT count(*) FROM "Organization") = 1;
UPDATE "TaskComment" SET "organizationId" = (SELECT "id" FROM "Organization") WHERE "organizationId" IS NULL AND (SELECT count(*) FROM "Organization") = 1;
UPDATE "Workspace" SET "organizationId" = (SELECT "id" FROM "Organization") WHERE "organizationId" IS NULL AND (SELECT count(*) FROM "Organization") = 1;
UPDATE "Page" SET "organizationId" = (SELECT "id" FROM "Organization") WHERE "organizationId" IS NULL AND (SELECT count(*) FROM "Organization") = 1;
UPDATE "EmployeeProfile" SET "organizationId" = (SELECT "id" FROM "Organization") WHERE "organizationId" IS NULL AND (SELECT count(*) FROM "Organization") = 1;
UPDATE "LeaveRequest" SET "organizationId" = (SELECT "id" FROM "Organization") WHERE "organizationId" IS NULL AND (SELECT count(*) FROM "Organization") = 1;
UPDATE "Notification" SET "organizationId" = (SELECT "id" FROM "Organization") WHERE "organizationId" IS NULL AND (SELECT count(*) FROM "Organization") = 1;
UPDATE "AuditLog" SET "organizationId" = (SELECT "id" FROM "Organization") WHERE "organizationId" IS NULL AND (SELECT count(*) FROM "Organization") = 1;
UPDATE "Integration" SET "organizationId" = (SELECT "id" FROM "Organization") WHERE "organizationId" IS NULL AND (SELECT count(*) FROM "Organization") = 1;
UPDATE "OutboxEvent" SET "organizationId" = (SELECT "id" FROM "Organization") WHERE "organizationId" IS NULL AND (SELECT count(*) FROM "Organization") = 1;
UPDATE "Holiday" SET "organizationId" = (SELECT "id" FROM "Organization") WHERE "organizationId" IS NULL AND (SELECT count(*) FROM "Organization") = 1;
UPDATE "Document" SET "organizationId" = (SELECT "id" FROM "Organization") WHERE "organizationId" IS NULL AND (SELECT count(*) FROM "Organization") = 1;
UPDATE "DocumentAck" SET "organizationId" = (SELECT "id" FROM "Organization") WHERE "organizationId" IS NULL AND (SELECT count(*) FROM "Organization") = 1;
UPDATE "ChecklistTemplate" SET "organizationId" = (SELECT "id" FROM "Organization") WHERE "organizationId" IS NULL AND (SELECT count(*) FROM "Organization") = 1;
UPDATE "Checklist" SET "organizationId" = (SELECT "id" FROM "Organization") WHERE "organizationId" IS NULL AND (SELECT count(*) FROM "Organization") = 1;
UPDATE "ChecklistTask" SET "organizationId" = (SELECT "id" FROM "Organization") WHERE "organizationId" IS NULL AND (SELECT count(*) FROM "Organization") = 1;
UPDATE "ExpenseClaim" SET "organizationId" = (SELECT "id" FROM "Organization") WHERE "organizationId" IS NULL AND (SELECT count(*) FROM "Organization") = 1;
UPDATE "Asset" SET "organizationId" = (SELECT "id" FROM "Organization") WHERE "organizationId" IS NULL AND (SELECT count(*) FROM "Organization") = 1;
UPDATE "AssetEvent" SET "organizationId" = (SELECT "id" FROM "Organization") WHERE "organizationId" IS NULL AND (SELECT count(*) FROM "Organization") = 1;
UPDATE "SalaryStructure" SET "organizationId" = (SELECT "id" FROM "Organization") WHERE "organizationId" IS NULL AND (SELECT count(*) FROM "Organization") = 1;
UPDATE "PayrollRun" SET "organizationId" = (SELECT "id" FROM "Organization") WHERE "organizationId" IS NULL AND (SELECT count(*) FROM "Organization") = 1;
UPDATE "Payslip" SET "organizationId" = (SELECT "id" FROM "Organization") WHERE "organizationId" IS NULL AND (SELECT count(*) FROM "Organization") = 1;
UPDATE "ReviewCycle" SET "organizationId" = (SELECT "id" FROM "Organization") WHERE "organizationId" IS NULL AND (SELECT count(*) FROM "Organization") = 1;
UPDATE "Goal" SET "organizationId" = (SELECT "id" FROM "Organization") WHERE "organizationId" IS NULL AND (SELECT count(*) FROM "Organization") = 1;
UPDATE "KeyResult" SET "organizationId" = (SELECT "id" FROM "Organization") WHERE "organizationId" IS NULL AND (SELECT count(*) FROM "Organization") = 1;
UPDATE "Review" SET "organizationId" = (SELECT "id" FROM "Organization") WHERE "organizationId" IS NULL AND (SELECT count(*) FROM "Organization") = 1;
UPDATE "Feedback" SET "organizationId" = (SELECT "id" FROM "Organization") WHERE "organizationId" IS NULL AND (SELECT count(*) FROM "Organization") = 1;
UPDATE "ShiftSwapRequest" SET "organizationId" = (SELECT "id" FROM "Organization") WHERE "organizationId" IS NULL AND (SELECT count(*) FROM "Organization") = 1;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "erasedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "LeaveBalance" ALTER COLUMN "organizationId" SET NOT NULL,
ALTER COLUMN "organizationId" SET DEFAULT current_setting('app.org_id'::text, true);

-- AlterTable
ALTER TABLE "Team" ALTER COLUMN "organizationId" SET NOT NULL,
ALTER COLUMN "organizationId" SET DEFAULT current_setting('app.org_id'::text, true);

-- AlterTable
ALTER TABLE "TeamMember" ALTER COLUMN "organizationId" SET NOT NULL,
ALTER COLUMN "organizationId" SET DEFAULT current_setting('app.org_id'::text, true);

-- AlterTable
ALTER TABLE "Shift" ALTER COLUMN "organizationId" SET NOT NULL,
ALTER COLUMN "organizationId" SET DEFAULT current_setting('app.org_id'::text, true);

-- AlterTable
ALTER TABLE "Leave" ALTER COLUMN "organizationId" SET NOT NULL,
ALTER COLUMN "organizationId" SET DEFAULT current_setting('app.org_id'::text, true);

-- AlterTable
ALTER TABLE "RotaGeneration" ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1,
ALTER COLUMN "organizationId" SET NOT NULL,
ALTER COLUMN "organizationId" SET DEFAULT current_setting('app.org_id'::text, true);

-- AlterTable
ALTER TABLE "WeekendRota" ALTER COLUMN "organizationId" SET NOT NULL,
ALTER COLUMN "organizationId" SET DEFAULT current_setting('app.org_id'::text, true);

-- AlterTable
ALTER TABLE "ShiftSwapRequest" ALTER COLUMN "organizationId" SET NOT NULL,
ALTER COLUMN "organizationId" SET DEFAULT current_setting('app.org_id'::text, true);

-- AlterTable
ALTER TABLE "AttendanceLog" ALTER COLUMN "organizationId" SET NOT NULL,
ALTER COLUMN "organizationId" SET DEFAULT current_setting('app.org_id'::text, true);

-- AlterTable
ALTER TABLE "AttendanceRequest" ALTER COLUMN "organizationId" SET NOT NULL,
ALTER COLUMN "organizationId" SET DEFAULT current_setting('app.org_id'::text, true);

-- AlterTable
ALTER TABLE "AttendanceSettings" ALTER COLUMN "organizationId" SET NOT NULL,
ALTER COLUMN "organizationId" SET DEFAULT current_setting('app.org_id'::text, true);

-- AlterTable
ALTER TABLE "Project" ALTER COLUMN "organizationId" SET NOT NULL,
ALTER COLUMN "organizationId" SET DEFAULT current_setting('app.org_id'::text, true);

-- AlterTable
ALTER TABLE "Task" ALTER COLUMN "organizationId" SET NOT NULL,
ALTER COLUMN "organizationId" SET DEFAULT current_setting('app.org_id'::text, true);

-- AlterTable
ALTER TABLE "TaskComment" ALTER COLUMN "organizationId" SET NOT NULL,
ALTER COLUMN "organizationId" SET DEFAULT current_setting('app.org_id'::text, true);

-- AlterTable
ALTER TABLE "Workspace" ALTER COLUMN "organizationId" SET NOT NULL,
ALTER COLUMN "organizationId" SET DEFAULT current_setting('app.org_id'::text, true);

-- AlterTable
ALTER TABLE "Page" ALTER COLUMN "organizationId" SET NOT NULL,
ALTER COLUMN "organizationId" SET DEFAULT current_setting('app.org_id'::text, true);

-- AlterTable
ALTER TABLE "EmployeeProfile" ALTER COLUMN "organizationId" SET NOT NULL,
ALTER COLUMN "organizationId" SET DEFAULT current_setting('app.org_id'::text, true);

-- AlterTable
ALTER TABLE "LeaveRequest" ALTER COLUMN "organizationId" SET NOT NULL,
ALTER COLUMN "organizationId" SET DEFAULT current_setting('app.org_id'::text, true);

-- AlterTable
ALTER TABLE "Notification" ALTER COLUMN "organizationId" SET NOT NULL,
ALTER COLUMN "organizationId" SET DEFAULT current_setting('app.org_id'::text, true);

-- AlterTable
ALTER TABLE "AuditLog" ALTER COLUMN "organizationId" SET NOT NULL,
ALTER COLUMN "organizationId" SET DEFAULT current_setting('app.org_id'::text, true);

-- AlterTable
ALTER TABLE "Integration" ALTER COLUMN "organizationId" SET NOT NULL,
ALTER COLUMN "organizationId" SET DEFAULT current_setting('app.org_id'::text, true);

-- AlterTable
ALTER TABLE "OutboxEvent" ALTER COLUMN "organizationId" SET NOT NULL,
ALTER COLUMN "organizationId" SET DEFAULT current_setting('app.org_id'::text, true);

-- AlterTable
ALTER TABLE "Holiday" ALTER COLUMN "organizationId" SET NOT NULL,
ALTER COLUMN "organizationId" SET DEFAULT current_setting('app.org_id'::text, true);

-- AlterTable
ALTER TABLE "Document" ALTER COLUMN "organizationId" SET NOT NULL,
ALTER COLUMN "organizationId" SET DEFAULT current_setting('app.org_id'::text, true);

-- AlterTable
ALTER TABLE "DocumentAck" ALTER COLUMN "organizationId" SET NOT NULL,
ALTER COLUMN "organizationId" SET DEFAULT current_setting('app.org_id'::text, true);

-- AlterTable
ALTER TABLE "ChecklistTemplate" ALTER COLUMN "organizationId" SET NOT NULL,
ALTER COLUMN "organizationId" SET DEFAULT current_setting('app.org_id'::text, true);

-- AlterTable
ALTER TABLE "Checklist" ALTER COLUMN "organizationId" SET NOT NULL,
ALTER COLUMN "organizationId" SET DEFAULT current_setting('app.org_id'::text, true);

-- AlterTable
ALTER TABLE "ChecklistTask" ALTER COLUMN "organizationId" SET NOT NULL,
ALTER COLUMN "organizationId" SET DEFAULT current_setting('app.org_id'::text, true);

-- AlterTable
ALTER TABLE "ExpenseClaim" ALTER COLUMN "organizationId" SET NOT NULL,
ALTER COLUMN "organizationId" SET DEFAULT current_setting('app.org_id'::text, true),
ALTER COLUMN "amount" SET DATA TYPE DECIMAL(14,2);

-- AlterTable
ALTER TABLE "Asset" ALTER COLUMN "organizationId" SET NOT NULL,
ALTER COLUMN "organizationId" SET DEFAULT current_setting('app.org_id'::text, true),
ALTER COLUMN "cost" SET DATA TYPE DECIMAL(14,2);

-- AlterTable
ALTER TABLE "AssetEvent" ALTER COLUMN "organizationId" SET NOT NULL,
ALTER COLUMN "organizationId" SET DEFAULT current_setting('app.org_id'::text, true);

-- AlterTable
ALTER TABLE "SalaryStructure" ALTER COLUMN "organizationId" SET NOT NULL,
ALTER COLUMN "organizationId" SET DEFAULT current_setting('app.org_id'::text, true),
ALTER COLUMN "annualCtc" SET DATA TYPE DECIMAL(14,2);

-- AlterTable
ALTER TABLE "PayrollRun" ALTER COLUMN "organizationId" SET NOT NULL,
ALTER COLUMN "organizationId" SET DEFAULT current_setting('app.org_id'::text, true);

-- AlterTable
ALTER TABLE "Payslip" ALTER COLUMN "organizationId" SET NOT NULL,
ALTER COLUMN "organizationId" SET DEFAULT current_setting('app.org_id'::text, true),
ALTER COLUMN "gross" SET DATA TYPE DECIMAL(14,2),
ALTER COLUMN "totalDeductions" SET DATA TYPE DECIMAL(14,2),
ALTER COLUMN "reimbursements" SET DATA TYPE DECIMAL(14,2),
ALTER COLUMN "net" SET DATA TYPE DECIMAL(14,2);

-- AlterTable
ALTER TABLE "ReviewCycle" ALTER COLUMN "organizationId" SET NOT NULL,
ALTER COLUMN "organizationId" SET DEFAULT current_setting('app.org_id'::text, true);

-- AlterTable
ALTER TABLE "Goal" ALTER COLUMN "organizationId" SET NOT NULL,
ALTER COLUMN "organizationId" SET DEFAULT current_setting('app.org_id'::text, true);

-- AlterTable
ALTER TABLE "KeyResult" ALTER COLUMN "organizationId" SET NOT NULL,
ALTER COLUMN "organizationId" SET DEFAULT current_setting('app.org_id'::text, true);

-- AlterTable
ALTER TABLE "Review" ALTER COLUMN "organizationId" SET NOT NULL,
ALTER COLUMN "organizationId" SET DEFAULT current_setting('app.org_id'::text, true);

-- AlterTable
ALTER TABLE "Feedback" ALTER COLUMN "organizationId" SET NOT NULL,
ALTER COLUMN "organizationId" SET DEFAULT current_setting('app.org_id'::text, true);

-- CreateTable
CREATE TABLE "JobRun" (
    "name" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "finishedAt" TIMESTAMP(3),
    "lastOkAt" TIMESTAMP(3),
    "error" TEXT,

    CONSTRAINT "JobRun_pkey" PRIMARY KEY ("name")
);

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveBalance" ADD CONSTRAINT "LeaveBalance_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Team" ADD CONSTRAINT "Team_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamMember" ADD CONSTRAINT "TeamMember_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Shift" ADD CONSTRAINT "Shift_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Leave" ADD CONSTRAINT "Leave_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RotaGeneration" ADD CONSTRAINT "RotaGeneration_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WeekendRota" ADD CONSTRAINT "WeekendRota_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShiftSwapRequest" ADD CONSTRAINT "ShiftSwapRequest_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendanceLog" ADD CONSTRAINT "AttendanceLog_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendanceRequest" ADD CONSTRAINT "AttendanceRequest_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendanceSettings" ADD CONSTRAINT "AttendanceSettings_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskComment" ADD CONSTRAINT "TaskComment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Workspace" ADD CONSTRAINT "Workspace_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Page" ADD CONSTRAINT "Page_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeProfile" ADD CONSTRAINT "EmployeeProfile_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Integration" ADD CONSTRAINT "Integration_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutboxEvent" ADD CONSTRAINT "OutboxEvent_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Holiday" ADD CONSTRAINT "Holiday_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentAck" ADD CONSTRAINT "DocumentAck_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChecklistTemplate" ADD CONSTRAINT "ChecklistTemplate_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Checklist" ADD CONSTRAINT "Checklist_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChecklistTask" ADD CONSTRAINT "ChecklistTask_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseClaim" ADD CONSTRAINT "ExpenseClaim_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetEvent" ADD CONSTRAINT "AssetEvent_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalaryStructure" ADD CONSTRAINT "SalaryStructure_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollRun" ADD CONSTRAINT "PayrollRun_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payslip" ADD CONSTRAINT "Payslip_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewCycle" ADD CONSTRAINT "ReviewCycle_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Goal" ADD CONSTRAINT "Goal_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KeyResult" ADD CONSTRAINT "KeyResult_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Review" ADD CONSTRAINT "Review_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Feedback" ADD CONSTRAINT "Feedback_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

