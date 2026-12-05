import { database } from "../../prisma/client";
import { Prisma } from "../../prisma/generated/client";
import { decimal, field, InventoryError } from "../inventory/inventory";

type Operator = { locationId: string; actorId: string; mayOverride: boolean };

const elapsedDays = (from: Date) => (Date.now() - from.getTime()) / 86_400_000;
const roundedShare = (amount: bigint, part: bigint, whole: bigint) => (amount * part + whole / 2n) / whole;

/** Refunds selected, previously sold quantities and restores each to its chosen stock condition. */
export async function postReturn(operator: Operator, data: FormData) {
  const receipt = field(data, "receipt").toUpperCase();
  const id = field(data, "return ID");
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new InventoryError("Return reference is invalid.");
  const reason = field(data, "reason", 300);
  const method = field(data, "refund method");
  if (method !== "cash" && method !== "original") throw new InventoryError("Select a refund method.");

  return database.$transaction(async (tx) => {
    const existing = await tx.saleReturn.findFirst({ where: { id, locationId: operator.locationId, actorId: operator.actorId } });
    if (existing) return existing.id;
    const sale = await tx.sale.findFirst({
      where: { locationId: operator.locationId, receiptNumber: receipt },
      include: {
        lines: { include: { returns: true, variant: { include: { article: { include: { category: true } } } } } },
        payments: { include: { tender: true } },
        returns: { include: { refunds: true } },
      },
    });
    if (!sale) throw new InventoryError("Receipt could not be found.");
    const shift = await tx.counterShift.findFirst({
      where: { locationId: operator.locationId, cashierId: operator.actorId, closedAt: null },
    });
    if (!shift) throw new InventoryError("Open a shift before recording refunds.");
    const items = sale.lines.flatMap((line) => {
      const quantity = decimal(field(data, line.id, 20, true) || "0");
      if (quantity.isZero()) return [];
      const category = line.variant.article.category;
      if ((!category.refundsAllowed || elapsedDays(sale.createdAt) > category.returnDays) && !operator.mayOverride) {
        throw new InventoryError(`Refund window or category rules require an owner or manager for ${line.description}.`);
      }
      if (category.unit === "PIECE" && !quantity.isInteger()) throw new InventoryError("Pieces must be returned in whole quantities.");
      const condition = field(data, `${line.id}-condition`);
      if (condition !== "SELLABLE" && condition !== "DAMAGED") throw new InventoryError("Select a valid stock condition.");
      const previous = line.returns.reduce((sum, item) => sum.add(item.quantity), new Prisma.Decimal(0));
      if (quantity.add(previous).gt(line.quantity)) throw new InventoryError(`Return quantity exceeds remaining units for ${line.description}.`);
      const sold = BigInt(line.quantity.mul(100).toFixed(0));
      const before = BigInt(previous.mul(100).toFixed(0));
      const after = BigInt(previous.add(quantity).mul(100).toFixed(0));
      const net = (line.unitPricePaisa * sold + 50n) / 100n - line.discountPaisa + line.taxPaisa;
      const amountPaisa = roundedShare(net, after, sold) - roundedShare(net, before, sold);
      return [{ saleLineId: line.id, variantId: line.variantId, rollId: line.rollId, quantity, condition, amountPaisa }] as const;
    });
    if (!items.length) throw new InventoryError("Enter a quantity for at least one item.");
    const totalPaisa = items.reduce((sum, row) => sum + row.amountPaisa, 0n);
    const previousRefunds = sale.returns.reduce((sum, item) => sum + item.totalPaisa, 0n);
    if (totalPaisa + previousRefunds > sale.totalPaisa) throw new InventoryError("Refund exceeds the original amount paid.");

    const cash = method === "cash" ? await tx.tender.findUnique({ where: { name: "Cash", active: true } }) : null;
    if (method === "cash" && !cash) throw new InventoryError("The Cash tender is unavailable.");
    const refunded = new Map<string, bigint>();
    for (const refund of sale.returns.flatMap((row) => row.refunds)) {
      refunded.set(refund.tenderId, (refunded.get(refund.tenderId) ?? 0n) + refund.amountPaisa);
    }
    let outstanding = totalPaisa;
    const refunds = cash ? [{ tenderId: cash.id, amountPaisa: totalPaisa }] : sale.payments.flatMap((payment) => {
      if (outstanding <= 0n) return [];
      const alreadyRefunded = refunded.get(payment.tenderId) ?? 0n;
      const applied = alreadyRefunded < payment.amountPaisa ? alreadyRefunded : payment.amountPaisa;
      refunded.set(payment.tenderId, alreadyRefunded - applied);
      const available = payment.amountPaisa - applied;
      const amountPaisa = outstanding < available ? outstanding : available;
      outstanding -= amountPaisa;
      return amountPaisa ? [{ tenderId: payment.tenderId, amountPaisa }] : [];
    });
    if (!cash && outstanding) throw new InventoryError("The original payment has insufficient refundable funds.");

    const saved = await tx.saleReturn.create({ data: {
      id, locationId: operator.locationId, actorId: operator.actorId, saleId: sale.id,
      shiftId: shift.id, reason, totalPaisa,
      lines: { create: items.map(({ variantId: _variant, rollId: _roll, ...item }) => item) },
      refunds: { create: refunds.filter((refund) => refund.amountPaisa > 0n) },
    } });
    await tx.stockMovement.createMany({ data: items.map((item) => ({
      locationId: operator.locationId, actorId: operator.actorId, reason, referenceId: saved.id,
      variantId: item.variantId, rollId: item.rollId, quantity: item.quantity,
      condition: item.condition, type: "SALE_RETURN",
    })) });
    await tx.auditEntry.create({ data: {
      locationId: operator.locationId, actorId: operator.actorId, action: "SALE_RETURN", subject: sale.id,
      detail: { returnId: saved.id, reason, receipt },
    } });
    return saved.id;
  }, { isolationLevel: "Serializable" });
}
