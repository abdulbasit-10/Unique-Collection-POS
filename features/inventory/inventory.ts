import { Prisma } from "../../prisma/generated/client";
import { database } from "../../prisma/client";

export class InventoryError extends Error {}
export type Manager = { actorId: string; locationId: string };

export function field(data: FormData, name: string, max = 100, optional = false) {
  const value = data.get(name);
  if (typeof value !== "string" || value.trim().length > max || (!optional && !value.trim())) {
    throw new InventoryError(`Check the ${name} field.`);
  }
  return value.trim();
}

export function decimal(input: string, allowZero = true) {
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(input)) throw new InventoryError("Use up to eight digits and two decimal places.");
  const value = new Prisma.Decimal(input);
  if (!allowZero && value.isZero()) throw new InventoryError("Quantity must be greater than zero.");
  return value;
}

function code(input: string) {
  if (!/^[ -~]{1,80}$/.test(input)) throw new InventoryError("A barcode must contain 1–80 printable ASCII characters.");
  return input;
}

async function audit(tx: Prisma.TransactionClient, manager: Manager, action: string, subject: string, detail: Prisma.InputJsonValue) {
  await tx.auditEntry.create({ data: { ...manager, action, subject, detail } });
}

function articleImages(data: FormData) {
  if (!data.has("image URLs")) return [];
  const urls = [...new Set(field(data, "image URLs", 8000, true).split(/\r?\n/).map((url) => url.trim()).filter(Boolean))];
  if (urls.length > 8 || urls.some((url) => {
    try {
      const parsed = new URL(url);
      return parsed.protocol !== "https:" || Boolean(parsed.username || parsed.password) || url.length > 1000;
    } catch { return true; }
  })) throw new InventoryError("Enter up to eight HTTPS image links, one per line.");
  return urls;
}

export async function updateArticleImages(manager: Manager, data: FormData) {
  const id = field(data, "article");
  const imageUrls = articleImages(data);
  await database.$transaction(async (tx) => {
    await tx.article.update({ where: { id }, data: { imageUrls } });
    await audit(tx, manager, "ARTICLE_IMAGES_CHANGED", id, { imageCount: imageUrls.length });
  });
}

/** Creates an article, its initial variant and its optional manufacturer barcode. */
export async function createArticle(manager: Manager, data: FormData) {
  const sku = code(field(data, "SKU", 80));
  const manufacturer = field(data, "brand barcode", 80, true);
  const categoryId = field(data, "category");
  const attributes = Object.fromEntries(field(data, "attributes", 300, true).split(",").filter(Boolean).map((pair) => {
    const match = /^([^=]+)=(.+)$/.exec(pair);
    if (!match) throw new InventoryError("Enter attributes as size=Medium,colour=Blue.");
    return [match[1].trim(), match[2].trim()];
  }));

  await database.$transaction(async (tx) => {
    const category = await tx.category.findUnique({ where: { id: categoryId } });
    if (!category) throw new InventoryError("Category is unavailable.");
    if (Object.keys(attributes).some((key) => !category.attributeKeys.includes(key))) {
      throw new InventoryError("Attributes must match the fields defined by the category.");
    }
    if (category.unit === "METER" && manufacturer) throw new InventoryError("Add the fabric barcode when receiving its roll.");
    const taxRate = decimal(field(data, "tax rate", 20, true) || "0");
    if (taxRate.gt(100)) throw new InventoryError("Tax rate cannot exceed 100 percent.");
    const article = await tx.article.create({ data: {
      taxBasisPoints: taxRate.mul(100).toNumber(),
      pctCode: field(data, "PCT code", 30, true) || null,
      categoryId,
      brandId: field(data, "brand", 100, true) || null,
      collectionId: field(data, "collection", 100, true) || null,
      designNumber: field(data, "design number"),
      name: field(data, "name"),
      imageUrls: articleImages(data),
      retailPricePaisa: BigInt(decimal(field(data, "retail price")).mul(100).toFixed(0)),
      costPricePaisa: BigInt(decimal(field(data, "cost price")).mul(100).toFixed(0)),
      reorderLevel: decimal(field(data, "reorder level")),
      variants: { create: {
        sku,
        attributes,
        ...(category.unit === "PIECE" && { barcodes: {
          create: [{ code: sku, source: "OWN" }, ...(manufacturer && manufacturer !== sku ? [{ code: code(manufacturer), source: "BRAND" }] : [])],
        } }),
      } },
    } });
    await audit(tx, manager, "ARTICLE_CREATED", article.id, { sku });
  });
}

/** Posts a goods receipt and its movements atomically. Each row is SKU, quantity, PKR cost and optional roll reference/barcode. */
export async function receiveStock(manager: Manager, data: FormData) {
  const orderId = data.has("purchase order") ? field(data, "purchase order", 100, true) : "";
  const supplierName = field(data, "supplier", 100, Boolean(orderId));
  const reference = field(data, "invoice reference");
  const invoice = field(data, "invoice date", 10);
  const invoiceDate = new Date(invoice + "T00:00:00Z");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(invoice) || !Number.isFinite(invoiceDate.getTime()) || invoiceDate.toISOString().slice(0, 10) !== invoice) {
    throw new InventoryError("Enter a valid supplier invoice date.");
  }
  const rows = field(data, "lines", 8000).split(/\r?\n/).map((row) => row.split("|").map((value) => value.trim()));
  if (rows.length > 50 || rows.some((row) => row.length < 3 || row.length > 5)) throw new InventoryError("Enter up to 50 valid stock rows.");

  await database.$transaction(async (tx) => {
    const order = orderId ? await tx.purchaseOrder.findFirst({ where: { id: orderId, locationId: manager.locationId }, include: { lines: true } }) : null;
    if (orderId && !order) throw new InventoryError("Purchase order is unavailable.");
    const supplierId = order?.supplierId ?? (await tx.supplier.upsert({
      where: { name: supplierName }, create: { name: supplierName }, update: {},
    })).id;
    const purchase = await tx.purchase.create({ data: {
      locationId: manager.locationId, supplierId, purchaseOrderId: order?.id, reference, invoiceDate, recordedBy: manager.actorId,
    } });
    for (const [sku, rawQuantity, rawCost, rollReference, manufacturer] of rows) {
      const quantity = decimal(rawQuantity, false);
      const unitCostPaisa = BigInt(decimal(rawCost).mul(100).toFixed(0));
      const variant = await tx.variant.findUnique({
        where: { sku, active: true }, include: { article: { include: { category: true } } },
      });
      if (!variant) throw new InventoryError(`Unknown SKU ${sku}.`);
      if (order) {
        const permitted = order.lines.find(({ variantId }) => variantId === variant.id);
        const posted = await tx.purchaseLine.aggregate({ where: { variantId: variant.id, purchase: { purchaseOrderId: order.id } }, _sum: { quantity: true } });
        if (!permitted || quantity.add(posted._sum.quantity ?? 0).gt(permitted.quantity)) throw new InventoryError(`Receipt exceeds the purchase order for ${sku}.`);
      }
      const fabric = variant.article.category.unit === "METER";
      if (fabric ? !rollReference : Boolean(rollReference || manufacturer) || !quantity.isInteger()) {
        throw new InventoryError(`Check quantity and roll details for ${sku}.`);
      }
      const roll = fabric ? await tx.fabricRoll.create({ data: {
        variantId: variant.id, locationId: manager.locationId, reference: code(rollReference),
      } }) : null;
      if (roll) {
        const own = code(`${sku}-${roll.reference}`);
        await tx.barcode.createMany({ data: [
          { variantId: variant.id, rollId: roll.id, code: own, source: "OWN" },
          ...(manufacturer && manufacturer !== own ? [{ variantId: variant.id, rollId: roll.id, code: code(manufacturer), source: "BRAND" }] : []),
        ] });
      }
      const line = await tx.purchaseLine.create({ data: {
        purchaseId: purchase.id, variantId: variant.id, rollId: roll?.id ?? null, quantity, unitCostPaisa,
      } });
      await tx.stockMovement.create({ data: {
        variantId: variant.id, rollId: roll?.id ?? null, locationId: manager.locationId,
        quantity, type: "PURCHASE", actorId: manager.actorId, referenceId: line.id,
      } });
    }
    await audit(tx, manager, "PURCHASE_POSTED", purchase.id, { reference, items: rows.length });
  }, { isolationLevel: "Serializable" });
}

/** Reconciles one counted variant/roll against its current sellable ledger balance. */
export async function countStock(manager: Manager, data: FormData) {
  const sku = field(data, "SKU");
  const reference = field(data, "roll reference", 100, true);
  const reason = field(data, "reason", 300);
  const expected = decimal(field(data, "expected quantity"));
  const counted = decimal(field(data, "counted quantity"));

  await database.$transaction(async (tx) => {
    const variant = await tx.variant.findUnique({ where: { sku }, include: { article: { include: { category: true } } } });
    if (!variant) throw new InventoryError("SKU is unavailable.");
    const fabric = variant.article.category.unit === "METER";
    const roll = reference ? await tx.fabricRoll.findUnique({ where: {
      locationId_variantId_reference: { locationId: manager.locationId, variantId: variant.id, reference },
    } }) : null;
    if (fabric ? !roll : Boolean(reference) || !counted.isInteger()) throw new InventoryError("Check the roll and counted quantity.");

    const stock = await tx.stockMovement.aggregate({
      where: { locationId: manager.locationId, variantId: variant.id, rollId: roll?.id ?? null, condition: "SELLABLE" },
      _sum: { quantity: true },
    });
    const balance = stock._sum.quantity ?? new Prisma.Decimal(0);
    if (!balance.eq(expected)) throw new InventoryError("Stock changed. Refresh and verify the count again.");
    const change = counted.sub(balance);
    if (!change.isZero()) await tx.stockMovement.create({ data: {
      locationId: manager.locationId, actorId: manager.actorId, variantId: variant.id, rollId: roll?.id,
      quantity: change, type: "ADJUSTMENT", reason,
    } });
    await audit(tx, manager, "STOCK_COUNTED", roll?.id ?? variant.id, {
      expected: expected.toFixed(), counted: counted.toFixed(), reason,
    });
  }, { isolationLevel: "Serializable" });
}

/** Edits a category while preserving the unit for any category already used by an article. */
export async function editCategory(manager: Manager, data: FormData) {
  const id = field(data, "category");
  const name = field(data, "name");
  const returnDays = Number(field(data, "return days"));
  const refundsAllowed = data.get("refunds allowed") === "on";
  if (!Number.isInteger(returnDays) || returnDays < 0 || returnDays > 365) throw new InventoryError("Return days must be between 0 and 365.");
  const unit = field(data, "unit");
  if (unit !== "PIECE" && unit !== "METER") throw new InventoryError("Select a stock unit.");
  const attributeKeys = [...new Set(field(data, "attributes", 300, true).split(",").map((key) => key.trim()).filter(Boolean))];
  await database.$transaction(async (tx) => {
    const category = await tx.category.findUnique({ where: { id }, include: { _count: { select: { articles: true } } } });
    if (!category) throw new InventoryError("Category is unavailable.");
    if (category._count.articles && unit !== category.unit) throw new InventoryError("An article already uses this category and its unit.");
    await tx.category.update({ where: { id }, data: { name, unit, attributeKeys, returnDays, refundsAllowed } });
    await audit(tx, manager, "CATEGORY_UPDATED", id, { name, unit, returnDays, refundsAllowed });
  }, { isolationLevel: "Serializable" });
}

/** Adds another sellable variant to an existing article. */
export async function addVariant(manager: Manager, data: FormData) {
  const sku = code(field(data, "SKU", 80));
  const manufacturer = field(data, "brand barcode", 80, true);
  const articleId = field(data, "article");
  const attributes = Object.fromEntries(field(data, "attributes", 300, true).split(",").filter(Boolean).map((pair) => {
    const match = /^([^=]+)=(.+)$/.exec(pair);
    if (!match) throw new InventoryError("Enter attributes as size=Medium,colour=Blue.");
    return [match[1].trim(), match[2].trim()];
  }));
  await database.$transaction(async (tx) => {
    const article = await tx.article.findUnique({ where: { id: articleId }, include: { category: true } });
    if (!article) throw new InventoryError("Article is unavailable.");
    if (Object.keys(attributes).some((key) => !article.category.attributeKeys.includes(key))) {
      throw new InventoryError("Attributes must match the fields defined by the category.");
    }
    if (article.category.unit === "METER" && manufacturer) throw new InventoryError("Enter the barcode when receiving the roll.");
    const variant = await tx.variant.create({ data: {
      articleId, sku, attributes,
      ...(article.category.unit === "PIECE" && { barcodes: {
        create: [{ code: sku, source: "OWN" }, ...(manufacturer && manufacturer !== sku ? [{ code: code(manufacturer), source: "BRAND" }] : [])],
      } }),
    } });
    await audit(tx, manager, "VARIANT_CREATED", variant.id, { sku });
  });
}

/** Writes an auditable supplier return against a received line and its current balance. */
export async function returnPurchase(manager: Manager, data: FormData) {
  const lineId = field(data, "purchase line");
  const quantity = decimal(field(data, "quantity"), false);
  const reason = field(data, "reason", 300);
  await database.$transaction(async (tx) => {
    const line = await tx.purchaseLine.findFirst({ where: { id: lineId, purchase: { locationId: manager.locationId } } });
    if (!line) throw new InventoryError("The receipt line is not available.");
    if (!line.rollId && !quantity.isInteger()) throw new InventoryError("Piece items require a whole quantity.");
    const stock = { locationId: manager.locationId, variantId: line.variantId, rollId: line.rollId, condition: "SELLABLE" as const };
    const [balance, returned] = await Promise.all([
      tx.stockMovement.aggregate({ where: stock, _sum: { quantity: true } }),
      tx.stockMovement.aggregate({ where: { ...stock, type: "PURCHASE_RETURN", referenceId: line.id }, _sum: { quantity: true } }),
    ]);
    if (!balance._sum.quantity?.gte(quantity) || quantity.gt(line.quantity.add(returned._sum.quantity ?? 0))) {
      throw new InventoryError("Quantity exceeds available stock or remaining received units.");
    }
    const movement = await tx.stockMovement.create({ data: {
      ...stock, quantity: quantity.negated(), referenceId: line.id, reason, type: "PURCHASE_RETURN", actorId: manager.actorId,
    } });
    await audit(tx, manager, "PURCHASE_RETURN", movement.id, { lineId, reason, quantity: quantity.toFixed() });
  }, { isolationLevel: "Serializable" });
}

/** Converts a measured fabric remnant to one unit of a separately priced piece SKU. */
export async function convertRemnant(manager: Manager, data: FormData) {
  const sku = field(data, "fabric SKU");
  const reference = field(data, "roll reference");
  const targetSku = field(data, "cut piece SKU");
  const meters = decimal(field(data, "meters"), false);
  const reason = field(data, "reason", 300);

  await database.$transaction(async (tx) => {
    const roll = await tx.fabricRoll.findFirst({
      where: { locationId: manager.locationId, reference, variant: { sku, active: true, article: { category: { unit: "METER" } } } },
    });
    if (!roll) throw new InventoryError("Fabric roll is unavailable at this location.");
    const target = await tx.variant.findUnique({
      where: { sku: targetSku, active: true, article: { category: { unit: "PIECE" } } },
    });
    if (!target) throw new InventoryError("Select an active cut-piece SKU priced per piece.");
    const balance = await tx.stockMovement.aggregate({
      where: { locationId: manager.locationId, variantId: roll.variantId, rollId: roll.id, condition: "SELLABLE" },
      _sum: { quantity: true },
    });
    if (!balance._sum.quantity?.gte(meters)) throw new InventoryError("The remnant exceeds the fabric roll's sellable balance.");
    const event = await tx.auditEntry.create({ data: {
      ...manager, action: "FABRIC_REMNANT_CONVERTED", subject: roll.id,
      detail: { targetSku, meters: meters.toFixed(2), reason },
    } });
    await tx.stockMovement.createMany({ data: [
      { ...manager, variantId: roll.variantId, rollId: roll.id, quantity: meters.negated(), type: "ADJUSTMENT", referenceId: event.id, reason },
      { ...manager, variantId: target.id, quantity: 1, type: "ADJUSTMENT", referenceId: event.id, reason },
    ] });
  }, { isolationLevel: "Serializable" });
}
