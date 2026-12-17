CREATE TABLE "Customer" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "locationId" TEXT NOT NULL REFERENCES "Location"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "phone" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "city" TEXT
);
CREATE UNIQUE INDEX "Customer_locationId_phone_key" ON "Customer"("locationId", "phone");
CREATE INDEX "Customer_locationId_name_idx" ON "Customer"("locationId", "name");
