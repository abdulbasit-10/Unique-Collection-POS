ALTER TABLE "Location"
  ADD COLUMN "websiteStockEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "websiteStockBufferHundredths" INTEGER NOT NULL DEFAULT 100 CHECK ("websiteStockBufferHundredths" >= 0);
