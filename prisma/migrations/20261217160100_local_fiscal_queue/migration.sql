BEGIN;

CREATE TABLE "FiscalDocument" (
    "sourceType" TEXT NOT NULL CHECK ("sourceType" IN ('SALE', 'RETURN', 'UNRECEIPTED_RETURN')),
    "sourceId" UUID NOT NULL,
    "locationId" TEXT NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING' CHECK ("status" IN ('PENDING', 'REVIEW', 'POSTED', 'FAILED')),
    "invoiceNumber" TEXT,
    "posId" TEXT,
    "qrData" TEXT,
    CONSTRAINT "FiscalDocument_pkey" PRIMARY KEY ("sourceType", "sourceId")
);

CREATE INDEX "FiscalDocument_locationId_status_recordedAt_idx" ON "FiscalDocument"("locationId", "status", "recordedAt");

CREATE FUNCTION enqueue_fiscal_document() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "FiscalDocument" ("sourceType", "sourceId", "locationId", "recordedAt", "status")
  VALUES (TG_ARGV[0], NEW.id, NEW."locationId", NEW."createdAt", TG_ARGV[1]);
  RETURN NEW;
END;
$$;

CREATE TRIGGER "sale_fiscal_queue" AFTER INSERT ON "Sale"
FOR EACH ROW EXECUTE FUNCTION enqueue_fiscal_document('SALE', 'PENDING');
CREATE TRIGGER "return_fiscal_queue" AFTER INSERT ON "SaleReturn"
FOR EACH ROW EXECUTE FUNCTION enqueue_fiscal_document('RETURN', 'PENDING');
CREATE TRIGGER "unreceipted_return_fiscal_queue" AFTER INSERT ON "UnreceiptedReturn"
FOR EACH ROW EXECUTE FUNCTION enqueue_fiscal_document('UNRECEIPTED_RETURN', 'REVIEW');

INSERT INTO "FiscalDocument" ("sourceType", "sourceId", "locationId", "recordedAt", "status", "invoiceNumber", "posId", "qrData")
SELECT 'SALE', id, "locationId", "createdAt", CASE WHEN "fiscalInvoiceNumber" IS NULL THEN 'PENDING' ELSE 'POSTED' END,
       "fiscalInvoiceNumber", "fiscalPosId", "fiscalQrData" FROM "Sale";

INSERT INTO "FiscalDocument" ("sourceType", "sourceId", "locationId", "recordedAt", "status")
SELECT 'RETURN', id, "locationId", "createdAt", 'PENDING' FROM "SaleReturn"
UNION ALL
SELECT 'UNRECEIPTED_RETURN', id, "locationId", "createdAt", 'REVIEW' FROM "UnreceiptedReturn";

COMMIT;
