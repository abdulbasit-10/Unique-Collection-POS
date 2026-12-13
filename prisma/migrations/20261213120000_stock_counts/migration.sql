ALTER TABLE "Purchase" ADD COLUMN "invoiceDate" DATE;

CREATE TABLE "StockCount" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "locationId" TEXT NOT NULL REFERENCES "Location"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "name" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "countedBy" TEXT NOT NULL,
    "approvedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "postedAt" TIMESTAMP(3)
);

CREATE TABLE "StockCountLine" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "stockCountId" TEXT NOT NULL REFERENCES "StockCount"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "variantId" TEXT NOT NULL,
    "rollId" TEXT,
    "description" TEXT NOT NULL,
    "expected" DECIMAL(10,2) NOT NULL,
    "counted" DECIMAL(10,2) NOT NULL
);

CREATE INDEX "StockCount_locationId_createdAt_idx" ON "StockCount"("locationId", "createdAt");
CREATE INDEX "StockCountLine_stockCountId_idx" ON "StockCountLine"("stockCountId");
CREATE TRIGGER "StockCountLine_append_only" BEFORE UPDATE OR DELETE ON "StockCountLine" FOR EACH ROW EXECUTE FUNCTION "reject_pos_ledger_mutation"();
