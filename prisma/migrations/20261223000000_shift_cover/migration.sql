-- CreateEnum
CREATE TYPE "CoverStatus" AS ENUM ('OPEN', 'FILLED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "OfferStatus" AS ENUM ('OFFERED', 'ACCEPTED', 'DECLINED', 'CLOSED');

-- CreateTable
CREATE TABLE "ShiftCover" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL DEFAULT current_setting('app.org_id'::text, true),
    "generationId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "startDate" TEXT NOT NULL,
    "endDate" TEXT NOT NULL,
    "reason" TEXT,
    "status" "CoverStatus" NOT NULL DEFAULT 'OPEN',
    "coveredById" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "filledAt" TIMESTAMP(3),

    CONSTRAINT "ShiftCover_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CoverOffer" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL DEFAULT current_setting('app.org_id'::text, true),
    "coverId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "status" "OfferStatus" NOT NULL DEFAULT 'OFFERED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "respondedAt" TIMESTAMP(3),

    CONSTRAINT "CoverOffer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ShiftCover_organizationId_status_idx" ON "ShiftCover"("organizationId", "status");

-- CreateIndex
CREATE INDEX "ShiftCover_generationId_idx" ON "ShiftCover"("generationId");

-- CreateIndex
CREATE INDEX "CoverOffer_organizationId_idx" ON "CoverOffer"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "CoverOffer_coverId_memberId_key" ON "CoverOffer"("coverId", "memberId");

-- AddForeignKey
ALTER TABLE "ShiftCover" ADD CONSTRAINT "ShiftCover_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShiftCover" ADD CONSTRAINT "ShiftCover_generationId_fkey" FOREIGN KEY ("generationId") REFERENCES "RotaGeneration"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoverOffer" ADD CONSTRAINT "CoverOffer_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoverOffer" ADD CONSTRAINT "CoverOffer_coverId_fkey" FOREIGN KEY ("coverId") REFERENCES "ShiftCover"("id") ON DELETE CASCADE ON UPDATE CASCADE;

