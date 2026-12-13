import { database } from "../../prisma/client";
import { Prisma } from "../../prisma/generated/client";
import { decimal, field, InventoryError, type Manager } from "./inventory";

const itemKey = (variantId: string, rollId: string | null) => `${variantId}/${rollId ?? ""}`;

async function ledger(tx: Prisma.TransactionClient, locationId: string) {
  const groups = await tx.stockMovement.groupBy({
    by: ["variantId", "rollId"],
    orderBy: [{ variantId: "asc" }, { rollId: "asc" }],
    where: { locationId, condition: "SELLABLE" },
    _sum: { quantity: true },
  });
  return new Map(groups.map((group) => [
    itemKey(group.variantId, group.rollId), group._sum?.quantity ?? new Prisma.Decimal(0),
  ]));
}

async function stockItems(tx: Prisma.TransactionClient, locationId: string, brandId: string | null) {
  const [variants, balances] = await Promise.all([
    tx.variant.findMany({
      where: { active: true, ...(brandId && { article: { brandId } }) },
      select: {
        id: true, sku: true,
        article: { select: { name: true, category: { select: { unit: true } } } },
        barcodes: { select: { code: true, rollId: true } },
        rolls: { where: { locationId }, select: { id: true, reference: true } },
      },
      orderBy: { sku: "asc" },
    }),
    ledger(tx, locationId),
  ]);
  return variants.flatMap((variant) => {
    const unit = variant.article.category.unit;
    const rolls = unit === "METER" ? variant.rolls : [{ id: null, reference: "" }];
    return rolls.map((roll) => {
      const key = itemKey(variant.id, roll.id);
      return {
        key, variantId: variant.id, rollId: roll.id, unit, sku: variant.sku,
        description: [variant.article.name, variant.sku, roll.reference].filter(Boolean).join(" · "),
        barcodes: variant.barcodes.filter((barcode) => barcode.rollId === roll.id).map((barcode) => barcode.code),
        expected: balances.get(key)?.toFixed(2) ?? "0.00",
      };
    });
  });
}

export async function countSheet(locationId: string, brandId: string | null) {
  return database.$transaction((tx) => stockItems(tx, locationId, brandId), { isolationLevel: "RepeatableRead" });
}

/** Records a frozen full-store or selected count for separate owner posting. */
export async function submitCount(manager: Manager, data: FormData) {
  const scope = field(data, "scope", 12);
  if (!["full", "brand", "selected"].includes(scope)) throw new InventoryError("Select a valid count scope.");
  const name = field(data, "name", 120);
  const brandId = scope === "brand" ? field(data, "brand") : null;
  await database.$transaction(async (tx) => {
    const brand = brandId ? await tx.brand.findUnique({ where: { id: brandId } }) : null;
    if (brandId && !brand) throw new InventoryError("Brand is unavailable.");
    const items = await stockItems(tx, manager.locationId, brandId);
    const lines = items.flatMap((item) => {
      const value = field(data, `count:${item.key}`, 14, true);
      if (!value && scope === "selected") return [];
      if (!value) throw new InventoryError(`Enter the count for ${item.description}.`);
      const counted = decimal(value);
      if (item.unit === "PIECE" && !counted.isInteger()) throw new InventoryError(`Enter whole pieces for ${item.description}.`);
      if (field(data, `expected:${item.key}`, 24) !== item.expected) {
        throw new InventoryError(`Stock changed for ${item.description}. Reload and count again.`);
      }
      return {
        variantId: item.variantId, rollId: item.rollId, description: item.description,
        counted, expected: new Prisma.Decimal(item.expected),
      };
    });
    if (!lines.length) throw new InventoryError("Enter at least one counted quantity.");
    const count = await tx.stockCount.create({ data: {
      locationId: manager.locationId, countedBy: manager.actorId, name,
      scope: brand ? `Brand: ${brand.name}` : scope === "full" ? "Full store" : "Selected items",
      lines: { create: lines },
    } });
    await tx.auditEntry.create({ data: {
      ...manager, action: "STOCK_COUNT_SUBMITTED", subject: count.id, detail: { name, lines: lines.length },
    } });
  }, { isolationLevel: "Serializable" });
}

/** Applies all variances atomically. A concurrent movement invalidates the frozen review. */
export async function postCount(manager: Manager, id: string) {
  await database.$transaction(async (tx) => {
    const count = await tx.stockCount.findFirst({ where: { id, locationId: manager.locationId }, include: { lines: true } });
    if (!count || count.postedAt) throw new InventoryError("This count is unavailable or has already been posted.");
    const balances = await ledger(tx, manager.locationId);
    const movements = count.lines.flatMap((line) => {
      const current = balances.get(itemKey(line.variantId, line.rollId)) ?? new Prisma.Decimal(0);
      if (!current.eq(line.expected)) {
        throw new InventoryError(`Stock changed for ${line.description}. Submit a fresh count before approval.`);
      }
      const quantity = line.counted.sub(line.expected);
      return quantity.isZero() ? [] : [{
        ...manager, variantId: line.variantId, rollId: line.rollId, quantity,
        type: "ADJUSTMENT" as const, referenceId: count.id, reason: `Stock count: ${count.name}`,
      }];
    });
    const updated = await tx.stockCount.updateMany({
      where: { id, postedAt: null }, data: { postedAt: new Date(), approvedBy: manager.actorId },
    });
    if (updated.count !== 1) throw new InventoryError("This count has already been posted.");
    if (movements.length) await tx.stockMovement.createMany({ data: movements });
    await tx.auditEntry.create({ data: {
      ...manager, action: "STOCK_COUNT_POSTED", subject: count.id, detail: { adjustments: movements.length },
    } });
  }, { isolationLevel: "Serializable" });
}
