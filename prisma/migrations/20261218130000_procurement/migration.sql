BEGIN;
CREATE TABLE "PurchaseOrder" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "locationId" TEXT NOT NULL REFERENCES "Location"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "supplierId" TEXT NOT NULL REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "reference" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "PurchaseOrder_locationId_supplierId_reference_key" ON "PurchaseOrder"("locationId", "supplierId", "reference");
CREATE TABLE "PurchaseOrderLine" (
  "orderId" TEXT NOT NULL REFERENCES "PurchaseOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "variantId" TEXT NOT NULL,
  "sku" TEXT NOT NULL,
  "quantity" DECIMAL(10,2) NOT NULL CHECK ("quantity" > 0),
  PRIMARY KEY ("orderId", "variantId")
);
ALTER TABLE "Purchase" ADD COLUMN "purchaseOrderId" TEXT REFERENCES "PurchaseOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "Purchase_purchaseOrderId_idx" ON "Purchase"("purchaseOrderId");
CREATE TABLE "SupplierPayment" (
  "id" UUID NOT NULL PRIMARY KEY,
  "locationId" TEXT NOT NULL REFERENCES "Location"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "supplierId" TEXT NOT NULL REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "actorId" TEXT NOT NULL,
  "amountPaisa" BIGINT NOT NULL CHECK ("amountPaisa" > 0),
  "reference" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "SupplierPayment_locationId_supplierId_createdAt_idx" ON "SupplierPayment"("locationId", "supplierId", "createdAt");
CREATE FUNCTION prevent_supplier_payment_edit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Supplier payments are append-only';
END;
$$;
CREATE TRIGGER immutable_supplier_payment BEFORE UPDATE OR DELETE ON "SupplierPayment"
FOR EACH ROW EXECUTE FUNCTION prevent_supplier_payment_edit();
COMMIT;
