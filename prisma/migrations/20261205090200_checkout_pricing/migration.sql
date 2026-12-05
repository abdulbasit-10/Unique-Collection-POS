-- AlterTable
ALTER TABLE "Article" ADD COLUMN     "pctCode" TEXT,
ADD COLUMN     "taxBasisPoints" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "receivedPaisa" BIGINT;

-- AlterTable
ALTER TABLE "Sale" ADD COLUMN     "customerPhone" TEXT,
ADD COLUMN     "discountApprovedBy" TEXT,
ADD COLUMN     "fiscalInvoiceNumber" TEXT,
ADD COLUMN     "fiscalPosId" TEXT,
ADD COLUMN     "fiscalQrData" TEXT;

-- AlterTable
ALTER TABLE "SaleLine" ADD COLUMN     "pctCode" TEXT,
ADD COLUMN     "taxBasisPoints" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "StaffAccount" ADD COLUMN     "pinHash" TEXT;
