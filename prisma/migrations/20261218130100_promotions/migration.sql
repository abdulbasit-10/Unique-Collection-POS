BEGIN;
CREATE TABLE "Promotion" (
  "id" TEXT PRIMARY KEY,
  "locationId" TEXT NOT NULL REFERENCES "Location"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "name" TEXT NOT NULL,
  "scope" TEXT NOT NULL CHECK ("scope" IN ('category', 'brand', 'collection', 'season', 'article')),
  "target" TEXT NOT NULL,
  "kind" TEXT NOT NULL CHECK ("kind" IN ('percent', 'fixed')),
  "value" BIGINT NOT NULL CHECK ("value" > 0 AND ("kind" <> 'percent' OR "value" <= 10000)),
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL CHECK ("endsAt" > "startsAt"),
  "active" BOOLEAN NOT NULL DEFAULT true
);
CREATE INDEX "Promotion_locationId_active_startsAt_endsAt_idx" ON "Promotion"("locationId", "active", "startsAt", "endsAt");
ALTER TABLE "SaleLine" ADD COLUMN "promotionPaisa" BIGINT NOT NULL DEFAULT 0;
COMMIT;
