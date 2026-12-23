-- Pay data becomes country-neutral. The old columns only fit India and can't be converted without
-- knowing each person's country, so refuse to run if there is anything to lose.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "SalaryStructure") OR EXISTS (SELECT 1 FROM "PayrollRun") OR EXISTS (SELECT 1 FROM "Payslip") THEN
    RAISE EXCEPTION 'Payroll tables are not empty. Export and clear them before this migration.';
  END IF;
  IF EXISTS (SELECT 1 FROM "Organization" WHERE "ptState" IS NOT NULL) THEN
    RAISE EXCEPTION 'Organization.ptState is in use. Note the value, set it to NULL, then add the state to each salary.';
  END IF;
END $$;

-- CreateEnum
CREATE TYPE "WorkerType" AS ENUM ('EMPLOYEE', 'CONTRACTOR', 'EOR');

-- CreateEnum
CREATE TYPE "InvoiceStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'PAID');

-- CreateEnum
CREATE TYPE "OAuthTokenKind" AS ENUM ('ACCESS', 'REFRESH');

-- CreateEnum
CREATE TYPE "PluginStatus" AS ENUM ('ACTIVE', 'PAUSED', 'NEEDS_REVIEW');

-- DropIndex
DROP INDEX "Holiday_organizationId_date_key";

-- DropIndex
DROP INDEX "PayrollRun_organizationId_month_key";

-- AlterTable
ALTER TABLE "AttendanceSettings" ALTER COLUMN "geofencingEnabled" SET DEFAULT false,
ALTER COLUMN "officeLat" DROP NOT NULL,
ALTER COLUMN "officeLat" DROP DEFAULT,
ALTER COLUMN "officeLng" DROP NOT NULL,
ALTER COLUMN "officeLng" DROP DEFAULT;

-- AlterTable
ALTER TABLE "EmployeeProfile" ADD COLUMN     "locationId" TEXT,
ADD COLUMN     "timezone" TEXT,
ADD COLUMN     "workerType" "WorkerType" NOT NULL DEFAULT 'EMPLOYEE';

-- AlterTable
ALTER TABLE "Organization" DROP COLUMN "ptState",
ADD COLUMN     "locale" TEXT NOT NULL DEFAULT 'en-US',
ADD COLUMN     "weekStart" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "weeklyHours" DOUBLE PRECISION NOT NULL DEFAULT 40,
ADD COLUMN     "workDays" INTEGER[] DEFAULT ARRAY[1, 2, 3, 4, 5]::INTEGER[],
ALTER COLUMN "country" SET DEFAULT 'US',
ALTER COLUMN "currency" SET DEFAULT 'USD',
ALTER COLUMN "timezone" SET DEFAULT 'UTC';

-- AlterTable
ALTER TABLE "Holiday" ADD COLUMN     "country" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "Asset" ADD COLUMN     "currency" TEXT;

-- AlterTable
ALTER TABLE "SalaryStructure" DROP COLUMN "annualCtc",
DROP COLUMN "bankAccount",
DROP COLUMN "basicPercent",
DROP COLUMN "esiEnabled",
DROP COLUMN "hraPercent",
DROP COLUMN "ifsc",
DROP COLUMN "pan",
DROP COLUMN "pfCapped",
DROP COLUMN "pfEnabled",
DROP COLUMN "ptEnabled",
DROP COLUMN "taxRegime",
DROP COLUMN "uan",
ADD COLUMN     "annualAmount" DECIMAL(14,2) NOT NULL,
ADD COLUMN     "country" TEXT NOT NULL,
ADD COLUMN     "currency" TEXT NOT NULL,
ADD COLUMN     "identifiers" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "settings" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "PayrollRun" ADD COLUMN     "country" TEXT NOT NULL,
ADD COLUMN     "currency" TEXT NOT NULL,
ADD COLUMN     "fxRate" DECIMAL(18,8);

-- AlterTable
ALTER TABLE "Payslip" DROP COLUMN "lopDays",
ADD COLUMN     "currency" TEXT NOT NULL,
ADD COLUMN     "unpaidDays" DOUBLE PRECISION NOT NULL;

-- CreateTable
CREATE TABLE "Location" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL DEFAULT current_setting('app.org_id'::text, true),
    "name" TEXT NOT NULL,
    "legalEntity" TEXT,
    "country" TEXT NOT NULL,
    "timezone" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "workDays" INTEGER[] DEFAULT ARRAY[1, 2, 3, 4, 5]::INTEGER[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Location_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeavePolicy" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL DEFAULT current_setting('app.org_id'::text, true),
    "country" TEXT NOT NULL DEFAULT '',
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "days" DOUBLE PRECISION NOT NULL,
    "paid" BOOLEAN NOT NULL DEFAULT true,
    "carryOverDays" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "LeavePolicy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContractorInvoice" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL DEFAULT current_setting('app.org_id'::text, true),
    "userId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "currency" TEXT NOT NULL,
    "lines" JSONB NOT NULL,
    "total" DECIMAL(14,2) NOT NULL,
    "note" TEXT,
    "status" "InvoiceStatus" NOT NULL DEFAULT 'DRAFT',
    "submittedAt" TIMESTAMP(3),
    "approverId" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContractorInvoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OAuthClient" (
    "id" TEXT NOT NULL,
    "metadata" JSONB NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OAuthClient_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OAuthGrant" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL DEFAULT current_setting('app.org_id'::text, true),
    "userId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "clientName" TEXT NOT NULL,
    "scopes" TEXT[],
    "resource" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "OAuthGrant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OAuthCode" (
    "hash" TEXT NOT NULL,
    "grantId" TEXT NOT NULL,
    "redirectUri" TEXT NOT NULL,
    "challenge" TEXT NOT NULL,
    "scopes" TEXT[],
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),

    CONSTRAINT "OAuthCode_pkey" PRIMARY KEY ("hash")
);

-- CreateTable
CREATE TABLE "OAuthToken" (
    "hash" TEXT NOT NULL,
    "grantId" TEXT NOT NULL,
    "kind" "OAuthTokenKind" NOT NULL,
    "scopes" TEXT[],
    "familyId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "OAuthToken_pkey" PRIMARY KEY ("hash")
);

-- CreateTable
CREATE TABLE "ApiClientRule" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL DEFAULT current_setting('app.org_id'::text, true),
    "clientId" TEXT NOT NULL,
    "allowed" BOOLEAN NOT NULL,
    "maxScopes" TEXT[],
    "decidedById" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ApiClientRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PluginInstall" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL DEFAULT current_setting('app.org_id'::text, true),
    "key" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "manifest" JSONB NOT NULL,
    "digest" TEXT NOT NULL,
    "scopes" TEXT[],
    "integrationId" TEXT,
    "status" "PluginStatus" NOT NULL DEFAULT 'ACTIVE',
    "installedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PluginInstall_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PendingAction" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL DEFAULT current_setting('app.org_id'::text, true),
    "userId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "clientName" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "summary" JSONB NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "result" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PendingAction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Location_organizationId_name_key" ON "Location"("organizationId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "LeavePolicy_organizationId_country_code_key" ON "LeavePolicy"("organizationId", "country", "code");

-- CreateIndex
CREATE INDEX "ContractorInvoice_organizationId_status_idx" ON "ContractorInvoice"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ContractorInvoice_organizationId_userId_number_key" ON "ContractorInvoice"("organizationId", "userId", "number");

-- CreateIndex
CREATE INDEX "OAuthGrant_organizationId_userId_idx" ON "OAuthGrant"("organizationId", "userId");

-- CreateIndex
CREATE INDEX "OAuthToken_grantId_idx" ON "OAuthToken"("grantId");

-- CreateIndex
CREATE INDEX "OAuthToken_familyId_idx" ON "OAuthToken"("familyId");

-- CreateIndex
CREATE INDEX "OAuthToken_expiresAt_idx" ON "OAuthToken"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "ApiClientRule_organizationId_clientId_key" ON "ApiClientRule"("organizationId", "clientId");

-- CreateIndex
CREATE UNIQUE INDEX "PluginInstall_integrationId_key" ON "PluginInstall"("integrationId");

-- CreateIndex
CREATE UNIQUE INDEX "PluginInstall_organizationId_key_key" ON "PluginInstall"("organizationId", "key");

-- CreateIndex
CREATE INDEX "PendingAction_organizationId_userId_idx" ON "PendingAction"("organizationId", "userId");

-- CreateIndex
CREATE INDEX "EmployeeProfile_locationId_idx" ON "EmployeeProfile"("locationId");

-- CreateIndex
CREATE UNIQUE INDEX "Holiday_organizationId_date_country_key" ON "Holiday"("organizationId", "date", "country");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollRun_organizationId_month_country_currency_key" ON "PayrollRun"("organizationId", "month", "country", "currency");

-- AddForeignKey
ALTER TABLE "EmployeeProfile" ADD CONSTRAINT "EmployeeProfile_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Location" ADD CONSTRAINT "Location_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeavePolicy" ADD CONSTRAINT "LeavePolicy_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContractorInvoice" ADD CONSTRAINT "ContractorInvoice_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContractorInvoice" ADD CONSTRAINT "ContractorInvoice_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContractorInvoice" ADD CONSTRAINT "ContractorInvoice_approverId_fkey" FOREIGN KEY ("approverId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OAuthGrant" ADD CONSTRAINT "OAuthGrant_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OAuthGrant" ADD CONSTRAINT "OAuthGrant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OAuthCode" ADD CONSTRAINT "OAuthCode_grantId_fkey" FOREIGN KEY ("grantId") REFERENCES "OAuthGrant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OAuthToken" ADD CONSTRAINT "OAuthToken_grantId_fkey" FOREIGN KEY ("grantId") REFERENCES "OAuthGrant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApiClientRule" ADD CONSTRAINT "ApiClientRule_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PluginInstall" ADD CONSTRAINT "PluginInstall_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PluginInstall" ADD CONSTRAINT "PluginInstall_integrationId_fkey" FOREIGN KEY ("integrationId") REFERENCES "Integration"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PendingAction" ADD CONSTRAINT "PendingAction_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PendingAction" ADD CONSTRAINT "PendingAction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- AlterTable
ALTER TABLE "Team" ADD COLUMN     "coverDays" INTEGER[] DEFAULT ARRAY[6]::INTEGER[],
ADD COLUMN     "limits" JSONB,
ADD COLUMN     "timezone" TEXT,
ADD COLUMN     "workDays" INTEGER[] DEFAULT ARRAY[1, 2, 3, 4, 5]::INTEGER[];

-- AlterTable
ALTER TABLE "RotaGeneration" ADD COLUMN     "coverDays" INTEGER[] DEFAULT ARRAY[6]::INTEGER[],
ADD COLUMN     "workDays" INTEGER[] DEFAULT ARRAY[1, 2, 3, 4, 5]::INTEGER[];

-- Existing organizations keep the leave types and days they had, now as editable policies.
INSERT INTO "LeavePolicy" ("id", "organizationId", "country", "code", "name", "days", "paid")
SELECT gen_random_uuid()::text, o."id", '', p.code, p.name, p.days, p.paid
FROM "Organization" o CROSS JOIN (VALUES ('CASUAL', 'Casual leave', 12, true), ('SICK', 'Sick leave', 10, true), ('EARNED', 'Earned leave', 15, true), ('UNPAID', 'Unpaid leave', 0, false)) AS p(code, name, days, paid);
