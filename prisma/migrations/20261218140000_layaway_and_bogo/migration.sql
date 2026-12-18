BEGIN;
ALTER TABLE "Promotion" DROP CONSTRAINT "Promotion_kind_check";
ALTER TABLE "Promotion" ADD COLUMN "freeUnits" INTEGER;
ALTER TABLE "Promotion" ADD CHECK (("kind" IN ('fixed', 'percent') AND "freeUnits" IS NULL) OR
  ("kind" = 'bogo' AND "value" BETWEEN 1 AND 100 AND "freeUnits" IS NOT NULL AND "freeUnits" BETWEEN 1 AND 100));
CREATE TABLE "Layaway" (
  "id" UUID PRIMARY KEY,
  "locationId" TEXT NOT NULL REFERENCES "Location"("id"),
  "customerId" TEXT NOT NULL REFERENCES "Customer"("id"),
  "variantId" TEXT NOT NULL REFERENCES "Variant"("id"),
  "description" TEXT NOT NULL,
  "quantity" INTEGER NOT NULL CHECK ("quantity" > 0),
  "pricePaisa" BIGINT NOT NULL,
  "costPaisa" BIGINT NOT NULL,
  "taxBasisPoints" INTEGER NOT NULL,
  "pctCode" TEXT,
  "totalPaisa" BIGINT NOT NULL,
  "depositPaisa" BIGINT NOT NULL CHECK ("depositPaisa" > 0 AND "depositPaisa" < "totalPaisa"),
  "status" TEXT NOT NULL DEFAULT 'OPEN' CHECK ("status" IN ('OPEN', 'COLLECTED', 'CANCELLED')),
  "saleId" UUID UNIQUE REFERENCES "Sale"("id"),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (("status" = 'COLLECTED') = ("saleId" IS NOT NULL))
);
CREATE INDEX "Layaway_locationId_status_createdAt_idx" ON "Layaway"("locationId", "status", "createdAt");
INSERT INTO "Tender" ("id", "name", "active") VALUES ('bayana-deposit', 'Bayana deposit', false);
COMMIT;
