ALTER TABLE "Article" ADD COLUMN "imageUrls" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
CREATE INDEX "Sale_locationId_customerPhone_idx" ON "Sale"("locationId", "customerPhone");
