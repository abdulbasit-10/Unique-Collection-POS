CREATE TABLE "StoreCreditVoucher" (
  "id" TEXT PRIMARY KEY,
  "code" TEXT NOT NULL UNIQUE,
  "locationId" TEXT NOT NULL,
  "returnId" UUID NOT NULL UNIQUE REFERENCES "SaleReturn"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "issuedPaisa" BIGINT NOT NULL CHECK ("issuedPaisa" > 0),
  "remainingPaisa" BIGINT NOT NULL CHECK ("remainingPaisa" >= 0),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StoreCreditVoucher_balance_check" CHECK ("remainingPaisa" <= "issuedPaisa")
);
CREATE INDEX "StoreCreditVoucher_locationId_idx" ON "StoreCreditVoucher"("locationId");

CREATE TABLE "StoreCreditRedemption" (
  "id" TEXT PRIMARY KEY,
  "voucherId" TEXT NOT NULL REFERENCES "StoreCreditVoucher"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "paymentId" TEXT NOT NULL UNIQUE REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "amountPaisa" BIGINT NOT NULL CHECK ("amountPaisa" > 0),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TRIGGER "StoreCreditRedemption_append_only" BEFORE UPDATE OR DELETE ON "StoreCreditRedemption" FOR EACH ROW EXECUTE FUNCTION "reject_pos_ledger_mutation"();
INSERT INTO "Tender" ("id", "name", "active") VALUES ('store-credit-tender', 'Store credit', true) ON CONFLICT ("name") DO NOTHING;
