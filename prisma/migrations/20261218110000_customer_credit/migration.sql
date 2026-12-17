BEGIN;
ALTER TABLE "Customer" ADD COLUMN "creditLimitPaisa" BIGINT NOT NULL DEFAULT 0 CHECK ("creditLimitPaisa" >= 0);
CREATE TABLE "CustomerCreditEntry" (
  "id" UUID PRIMARY KEY,
  "customerId" TEXT NOT NULL REFERENCES "Customer"("id") ON UPDATE CASCADE ON DELETE RESTRICT,
  "saleId" UUID NOT NULL REFERENCES "Sale"("id") ON UPDATE CASCADE ON DELETE RESTRICT,
  "kind" TEXT NOT NULL,
  "amountPaisa" BIGINT NOT NULL,
  "actorId" TEXT NOT NULL,
  "shiftId" TEXT NOT NULL,
  "tenderId" TEXT REFERENCES "Tender"("id") ON UPDATE CASCADE ON DELETE RESTRICT,
  "reference" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (("kind" = 'SALE' AND "amountPaisa" > 0 AND "tenderId" IS NULL) OR
         ("kind" = 'RETURN' AND "amountPaisa" < 0 AND "tenderId" IS NULL) OR
         ("kind" = 'PAYMENT' AND "amountPaisa" < 0 AND "tenderId" IS NOT NULL))
);
CREATE INDEX "CustomerCreditEntry_customerId_createdAt_idx" ON "CustomerCreditEntry"("customerId", "createdAt");
CREATE INDEX "CustomerCreditEntry_saleId_idx" ON "CustomerCreditEntry"("saleId");
CREATE UNIQUE INDEX "one_customer_credit_charge_per_sale" ON "CustomerCreditEntry"("saleId") WHERE "kind" = 'SALE';
CREATE FUNCTION prevent_customer_credit_edit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Customer credit entries are append-only';
END;
$$;
CREATE TRIGGER immutable_customer_credit BEFORE UPDATE OR DELETE ON "CustomerCreditEntry"
FOR EACH ROW EXECUTE FUNCTION prevent_customer_credit_edit();
INSERT INTO "Tender" ("id", "name", "active")
SELECT 'customer-credit', 'Customer credit', true
WHERE NOT EXISTS (SELECT 1 FROM "Tender" WHERE lower(trim("name")) IN ('customer credit', 'udhaar'));
COMMIT;
