-- AlterTable
ALTER TABLE "Category" ADD COLUMN     "refundsAllowed" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "returnDays" INTEGER NOT NULL DEFAULT 7;

-- CreateTable
CREATE TABLE "SaleReturn" (
    "id" UUID NOT NULL,
    "saleId" UUID NOT NULL,
    "locationId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "shiftId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "totalPaisa" BIGINT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SaleReturn_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SaleReturnLine" (
    "id" TEXT NOT NULL,
    "returnId" UUID NOT NULL,
    "saleLineId" TEXT NOT NULL,
    "quantity" DECIMAL(10,2) NOT NULL,
    "amountPaisa" BIGINT NOT NULL,
    "condition" "StockCondition" NOT NULL,

    CONSTRAINT "SaleReturnLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SaleRefund" (
    "id" TEXT NOT NULL,
    "returnId" UUID NOT NULL,
    "tenderId" TEXT NOT NULL,
    "amountPaisa" BIGINT NOT NULL,

    CONSTRAINT "SaleRefund_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SaleReturn_locationId_createdAt_idx" ON "SaleReturn"("locationId", "createdAt");

-- CreateIndex
CREATE INDEX "SaleReturn_saleId_idx" ON "SaleReturn"("saleId");

-- CreateIndex
CREATE INDEX "SaleReturnLine_saleLineId_idx" ON "SaleReturnLine"("saleLineId");

-- CreateIndex
CREATE UNIQUE INDEX "SaleReturnLine_returnId_saleLineId_key" ON "SaleReturnLine"("returnId", "saleLineId");

-- AddForeignKey
ALTER TABLE "SaleReturn" ADD CONSTRAINT "SaleReturn_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaleReturnLine" ADD CONSTRAINT "SaleReturnLine_returnId_fkey" FOREIGN KEY ("returnId") REFERENCES "SaleReturn"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaleReturnLine" ADD CONSTRAINT "SaleReturnLine_saleLineId_fkey" FOREIGN KEY ("saleLineId") REFERENCES "SaleLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaleRefund" ADD CONSTRAINT "SaleRefund_returnId_fkey" FOREIGN KEY ("returnId") REFERENCES "SaleReturn"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaleRefund" ADD CONSTRAINT "SaleRefund_tenderId_fkey" FOREIGN KEY ("tenderId") REFERENCES "Tender"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TRIGGER "SaleReturn_append_only" BEFORE UPDATE OR DELETE ON "SaleReturn" FOR EACH ROW EXECUTE FUNCTION "reject_pos_ledger_mutation"();
CREATE TRIGGER "SaleReturnLine_append_only" BEFORE UPDATE OR DELETE ON "SaleReturnLine" FOR EACH ROW EXECUTE FUNCTION "reject_pos_ledger_mutation"();
CREATE TRIGGER "SaleRefund_append_only" BEFORE UPDATE OR DELETE ON "SaleRefund" FOR EACH ROW EXECUTE FUNCTION "reject_pos_ledger_mutation"();
