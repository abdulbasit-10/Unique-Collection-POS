import { database } from "../../prisma/client";

export function onlineQuantity(stockHundredths: number, bufferHundredths: number, enabled: boolean) {
  return enabled ? Math.max(0, stockHundredths - bufferHundredths) : 0;
}

export async function websiteStockPreview(locationId: string) {
  const [location, stock, variants] = await database.$transaction([
    database.location.findUniqueOrThrow({ where: { id: locationId }, select: { websiteStockEnabled: true, websiteStockBufferHundredths: true } }),
    database.stockMovement.groupBy({ by: ["variantId"], where: { locationId, condition: "SELLABLE" }, orderBy: { variantId: "asc" }, _sum: { quantity: true } }),
    database.variant.findMany({ where: { active: true }, orderBy: { sku: "asc" }, select: { id: true, sku: true, article: { select: { name: true, category: { select: { unit: true } } } } } }),
  ], { isolationLevel: "RepeatableRead" });
  const counts = new Map(stock.map((row) => [row.variantId, row._sum?.quantity?.mul(100).toNumber() ?? 0]));
  return { ...location, rows: variants.map((variant) => {
    const quantity = counts.get(variant.id) ?? 0;
    const unit = variant.article.category.unit;
    const buffer = unit === "PIECE" ? Math.ceil(location.websiteStockBufferHundredths / 100) * 100 : location.websiteStockBufferHundredths;
    return { sku: variant.sku, article: variant.article.name, unit, quantity, sellable: onlineQuantity(quantity, buffer, true) };
  }) };
}
