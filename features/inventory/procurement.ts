import { database } from "../../prisma/client";
import { Prisma } from "../../prisma/generated/client";
import { decimal, field, InventoryError, type Manager } from "./inventory";

export async function createPurchaseOrder(manager: Manager, data: FormData) {
  const name = field(data, "supplier"), reference = field(data, "reference");
  const rows = field(data, "lines", 8000).split(/\r?\n/).map((row) => row.split("|").map((value) => value.trim()));
  if (rows.length > 50 || rows.some((row) => row.length !== 2 || !row[0]) || new Set(rows.map(([sku]) => sku)).size !== rows.length) {
    throw new InventoryError("Enter up to 50 unique SKU and quantity rows.");
  }
  return database.$transaction(async (tx) => {
    const lines = await Promise.all(rows.map(async ([sku, raw]) => {
      const variant = await tx.variant.findUnique({ where: { sku, active: true }, include: { article: { include: { category: true } } } });
      if (!variant) throw new InventoryError(`Unknown SKU ${sku}.`);
      const quantity = decimal(raw, false);
      if (variant.article.category.unit === "PIECE" && !quantity.isInteger()) throw new InventoryError("Piece items require a whole quantity.");
      return { sku, variantId: variant.id, quantity };
    }));
    const supplier = await tx.supplier.upsert({ where: { name }, create: { name }, update: {} });
    const order = await tx.purchaseOrder.create({ data: { locationId: manager.locationId, supplierId: supplier.id, reference, lines: { create: lines } } });
    await tx.auditEntry.create({ data: { ...manager, action: "PURCHASE_ORDER_CREATED", subject: order.id, detail: { reference } } });
    return order;
  });
}

export async function purchaseOrders(locationId: string) {
  const orders = await database.purchaseOrder.findMany({ where: { locationId }, orderBy: { createdAt: "desc" }, include: {
    supplier: { select: { name: true } }, lines: true, receipts: { select: { lines: { select: { variantId: true, quantity: true } } } },
  } });
  return orders.map((order) => {
    const received = new Map<string, Prisma.Decimal>();
    for (const line of order.receipts.flatMap((receipt) => receipt.lines)) {
      received.set(line.variantId, line.quantity.add(received.get(line.variantId) ?? 0));
    }
    const lines = order.lines.map((line) => ({ ...line, remaining: line.quantity.sub(received.get(line.variantId) ?? 0) }));
    return { id: order.id, reference: order.reference, supplier: order.supplier.name, lines, complete: lines.every((line) => line.remaining.lte(0)) };
  });
}

const value = (price: bigint, quantity: Prisma.Decimal) => (price * BigInt(quantity.mul(100).abs().toFixed(0)) + 50n) / 100n;

async function ledger(tx: Prisma.TransactionClient, locationId: string, supplierId: string) {
  const [purchases, payments] = await Promise.all([
    tx.purchase.findMany({ where: { locationId, supplierId }, include: { lines: true } }),
    tx.supplierPayment.findMany({ where: { locationId, supplierId } }),
  ]);
  const lines = new Map(purchases.flatMap((purchase) => purchase.lines).map((line) => [line.id, line.unitCostPaisa]));
  const returns = await tx.stockMovement.findMany({ where: { locationId, type: "PURCHASE_RETURN", referenceId: { in: [...lines.keys()] } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  const returned = new Map<string, Prisma.Decimal>();
  const entries = [
    ...purchases.map((row) => ({ id: row.id, kind: "Purchase", reference: row.reference, date: row.invoiceDate ?? row.createdAt,
      amount: row.lines.reduce((sum, line) => sum + value(line.unitCostPaisa, line.quantity), 0n) })),
    ...returns.map((row) => {
      const key = row.referenceId ?? "";
      const previous = returned.get(key) ?? new Prisma.Decimal(0);
      const next = previous.add(row.quantity.abs());
      returned.set(key, next);
      const price = lines.get(key) ?? 0n;
      return { id: row.id, kind: "Supplier return", reference: row.reason ?? "", date: row.createdAt, amount: value(price, previous) - value(price, next) };
    }),
    ...payments.map((row) => ({ id: row.id, kind: "Payment", reference: row.reference, date: row.createdAt, amount: -row.amountPaisa })),
  ];
  return { entries: entries.sort((a, b) => +b.date - +a.date || a.id.localeCompare(b.id)), balance: entries.reduce((sum, entry) => sum + entry.amount, 0n) };
}

export function supplierLedger(locationId: string, supplierId: string) {
  return database.$transaction((tx) => ledger(tx, locationId, supplierId), { isolationLevel: "RepeatableRead" });
}

export async function recordSupplierPayment(manager: Manager, data: FormData) {
  const id = field(data, "payment ID"), supplierId = field(data, "supplier"), reference = field(data, "reference");
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) throw new InventoryError("Payment reference is invalid.");
  const amountPaisa = BigInt(decimal(field(data, "amount"), false).mul(100).toFixed(0));
  return database.$transaction(async (tx) => {
    const supplier = await tx.supplier.findFirst({ where: { id: supplierId, purchases: { some: { locationId: manager.locationId } } } });
    if (!supplier) throw new InventoryError("Supplier is unavailable at this store.");
    const prior = await tx.supplierPayment.findUnique({ where: { id } });
    if (prior) {
      if (prior.locationId !== manager.locationId || prior.supplierId !== supplierId || prior.actorId !== manager.actorId || prior.amountPaisa !== amountPaisa || prior.reference !== reference) {
        throw new InventoryError("Payment reference was already used.");
      }
      return;
    }
    const { balance } = await ledger(tx, manager.locationId, supplierId);
    if (amountPaisa > balance) throw new InventoryError("Payment exceeds the supplier balance.");
    await tx.supplierPayment.create({ data: { ...manager, id, supplierId, amountPaisa, reference } });
    await tx.auditEntry.create({ data: { ...manager, action: "SUPPLIER_PAYMENT_RECORDED", subject: id, detail: { supplierId, amountPaisa: String(amountPaisa) } } });
  }, { isolationLevel: "Serializable" });
}
