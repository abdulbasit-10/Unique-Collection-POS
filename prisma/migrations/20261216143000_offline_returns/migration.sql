CREATE TABLE "OfflinePermit" (
  "id" TEXT PRIMARY KEY,
  "locationId" TEXT NOT NULL,
  "counterId" TEXT NOT NULL,
  "cashierId" TEXT NOT NULL,
  "shiftId" TEXT NOT NULL,
  "tenderId" TEXT NOT NULL,
  "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "catalogue" JSONB NOT NULL,
  "tenders" JSONB NOT NULL,
  "nextNumber" INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX "OfflinePermit_counterId_cashierId_expiresAt_idx" ON "OfflinePermit"("counterId","cashierId","expiresAt");

CREATE TABLE "UnreceiptedReturn" (
  "id" UUID PRIMARY KEY,
  "locationId" TEXT NOT NULL,
  "shiftId" TEXT NOT NULL,
  "approvedBy" TEXT NOT NULL,
  "variantId" TEXT NOT NULL,
  "rollId" TEXT,
  "description" TEXT NOT NULL,
  "quantity" DECIMAL(10,2) NOT NULL,
  "condition" "StockCondition" NOT NULL,
  "reason" TEXT NOT NULL,
  "amountPaisa" BIGINT NOT NULL CHECK ("amountPaisa" > 0),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "UnreceiptedReturn_locationId_createdAt_idx" ON "UnreceiptedReturn"("locationId","createdAt");
CREATE TRIGGER "UnreceiptedReturn_append_only" BEFORE UPDATE OR DELETE ON "UnreceiptedReturn" FOR EACH ROW EXECUTE FUNCTION "reject_pos_ledger_mutation"();
ALTER TABLE "StoreCreditVoucher" ALTER COLUMN "returnId" DROP NOT NULL;
ALTER TABLE "StoreCreditVoucher" ADD COLUMN "unreceiptedReturnId" UUID UNIQUE REFERENCES "UnreceiptedReturn"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "StoreCreditVoucher" ADD CONSTRAINT "StoreCreditVoucher_single_origin_check" CHECK (num_nonnulls("returnId","unreceiptedReturnId") = 1);
