import { database } from "../../prisma/client";
import type { Product } from "./model";

/** Loads active sellable items and their ledger balances for the configured store. */
export async function loadCatalogue(locationId?: string) {
  const locations = await database.location.findMany({ where: locationId ? { id: locationId } : undefined, take: 2, select: { id: true, name: true } });
  if (locations.length !== 1) return { products: [], location: null };
  const [location] = locations;
  const [variants, balances] = await database.$transaction([
    database.variant.findMany({
      where: { active: true },
      include: {
        article: { include: { category: true, brand: true, collection: true } },
        barcodes: true,
        rolls: { where: { locationId: location.id } },
      },
      orderBy: { sku: "asc" },
    }),
    database.stockMovement.groupBy({
      by: ["variantId", "rollId"],
      orderBy: [{ variantId: "asc" }, { rollId: "asc" }],
      where: { locationId: location.id, condition: "SELLABLE" },
      _sum: { quantity: true },
    }),
  ], { isolationLevel: "RepeatableRead" });

  const stock = new Map(balances.map((row) => [
    `${row.variantId}/${row.rollId ?? ""}`,
    Math.max(0, row._sum?.quantity?.mul(100).toNumber() ?? 0),
  ]));

  const products = variants.flatMap((variant): Product[] => {
    const { article } = variant;
    const unit = article.category.unit;
    const base = {
      brand: article.brand?.name ?? "",
      name: article.name,
      ...(article.imageUrls[0] && { imageUrl: article.imageUrls[0] }),
      category: article.category.name,
      designNumber: article.designNumber,
      promotionTarget: { category: article.categoryId, article: article.id, brand: article.brandId ?? undefined, collection: article.collectionId ?? undefined, season: article.collection?.season },
      unit,
      pricePaisa: Number(article.retailPricePaisa),
      taxBasisPoints: article.taxBasisPoints,
      color: unit === "METER" ? "sand" : "olive",
    };
    if (unit === "PIECE") return [{
      ...base,
      sku: variant.sku,
      variantId: variant.id,
      rollId: null,
      detail: article.designNumber,
      barcodes: variant.barcodes.filter((barcode) => barcode.rollId === null).map((barcode) => barcode.code),
      stockHundredths: stock.get(`${variant.id}/`) ?? 0,
    }];

    return variant.rolls.map((roll) => ({
      ...base,
      sku: `${variant.sku} / ${roll.reference}`,
      detail: roll.reference,
      variantId: variant.id,
      rollId: roll.id,
      barcodes: variant.barcodes.filter((barcode) => barcode.rollId === roll.id).map((barcode) => barcode.code),
      stockHundredths: stock.get(`${variant.id}/${roll.id}`) ?? 0,
    }));
  });
  return { products, location: location.name };
}




