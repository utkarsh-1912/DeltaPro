-- AlterTable
ALTER TABLE "Task" ADD COLUMN "dueDate" DATE;

-- AlterTable
ALTER TABLE "Document" ADD COLUMN "expiresAt" DATE;

-- Columns nothing reads any more.
ALTER TABLE "TeamMember" DROP COLUMN "lastShiftId";
ALTER TABLE "SalaryStructure" DROP COLUMN "effectiveFrom";
