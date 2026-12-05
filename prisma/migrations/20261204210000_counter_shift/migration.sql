CREATE TABLE "CounterShift" (
    "id" TEXT NOT NULL,
    "locationId" TEXT NOT NULL REFERENCES "Location"("id") ON DELETE RESTRICT,
    "cashierId" TEXT NOT NULL,
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMP(3),
    CONSTRAINT "CounterShift_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CounterShift_locationId_cashierId_closedAt_idx" ON "CounterShift"("locationId", "cashierId", "closedAt");
