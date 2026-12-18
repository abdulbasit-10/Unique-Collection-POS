import { randomUUID } from "node:crypto";
import { database } from "../../prisma/client";
import { parseHundredths } from "../checkout/model";
import { field, InventoryError, type Manager } from "./inventory";

export const BAYANA_TENDER_ID = "bayana-deposit";
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export async function reserveLayaway(manager: Manager, data: FormData) {
  const id = field(data, "reservation"), customerId = field(data, "customer"), variantId = field(data, "item");
  const raw = field(data, "quantity"), quantity = Number(raw);
  const deposit = parseHundredths(field(data, "deposit"));
  if (!uuid.test(id) || !/^\d{1,3}$/.test(raw) || quantity < 1 || !deposit) throw new InventoryError("Enter a valid quantity and cash deposit.");
  const depositPaisa = BigInt(deposit);
  return database.$transaction(async (tx) => {
    const prior = await tx.layaway.findUnique({ where: { id } });
    if (prior) {
      if (prior.locationId !== manager.locationId || prior.customerId !== customerId || prior.variantId !== variantId || prior.quantity !== quantity || prior.depositPaisa !== depositPaisa) {
        throw new InventoryError("The reservation reference was already used.");
      }
      return prior;
    }
    const customer = await tx.customer.findFirst({ where: { id: customerId, locationId: manager.locationId } });
    const variant = await tx.variant.findUnique({ where: { id: variantId, active: true, article: { category: { unit: "PIECE" } } }, include: { article: true } });
    const shift = await tx.counterShift.findFirst({ where: { locationId: manager.locationId, cashierId: manager.actorId, closedAt: null } });
    if (!customer || !variant || !shift) throw new InventoryError("Choose a store customer and a piece item, and open a cash shift.");
    const stock = { locationId: manager.locationId, variantId, rollId: null, condition: "SELLABLE" as const };
    const balance = await tx.stockMovement.aggregate({ where: stock, _sum: { quantity: true } });
    if (!balance._sum.quantity?.gte(quantity)) throw new InventoryError("Not enough sellable stock to reserve.");
    const { article } = variant;
    const subtotal = article.retailPricePaisa * BigInt(quantity);
    const tax = (subtotal * BigInt(article.taxBasisPoints) + 5000n) / 10000n;
    const totalPaisa = subtotal + tax;
    if (depositPaisa >= totalPaisa) throw new InventoryError("The deposit must be lower than the reservation total.");
    const reservation = await tx.layaway.create({ data: { id, customerId, variantId, quantity, locationId: manager.locationId,
      description: article.name, pricePaisa: article.retailPricePaisa, costPaisa: article.costPricePaisa, taxBasisPoints: article.taxBasisPoints,
      pctCode: article.pctCode, depositPaisa, totalPaisa } });
    await tx.stockMovement.create({ data: { ...stock, quantity: -quantity, type: "ADJUSTMENT", referenceId: id, actorId: manager.actorId, reason: "Bayana reservation" } });
    await tx.cashMovement.create({ data: { shiftId: shift.id, actorId: manager.actorId, amountPaisa: depositPaisa, reason: `Bayana deposit ${id}` } });
    await tx.auditEntry.create({ data: { ...manager, subject: id, action: "BAYANA_RESERVED", detail: {} } });
    return reservation;
  }, { isolationLevel: "Serializable" });
}

export async function closeLayaway(manager: Manager, id: string, mode: "collect" | "cancel") {
  if (!uuid.test(id)) throw new InventoryError("Reservation is unavailable.");
  return database.$transaction(async (tx) => {
    const row = await tx.layaway.findFirst({ where: { id, locationId: manager.locationId } });
    if (!row) throw new InventoryError("Reservation is unavailable.");
    if (row.status === (mode === "collect" ? "COLLECTED" : "CANCELLED")) return row.saleId;
    if (row.status !== "OPEN") throw new InventoryError("This reservation already closed.");
    const shift = await tx.counterShift.findFirst({ where: { locationId: manager.locationId, cashierId: manager.actorId, closedAt: null } });
    if (!shift) throw new InventoryError("Open a cash shift first.");
    const stock = { locationId: manager.locationId, variantId: row.variantId, actorId: manager.actorId };
    await tx.stockMovement.create({ data: { ...stock, quantity: row.quantity, type: "ADJUSTMENT", referenceId: id, reason: "Release bayana reservation" } });
    let saleId = null;
    if (mode === "cancel") {
      await tx.cashMovement.create({ data: { shiftId: shift.id, actorId: manager.actorId, amountPaisa: -row.depositPaisa, reason: `Bayana cancellation ${id}` } });
    } else {
      const [customer, cash] = await Promise.all([
        tx.customer.findUniqueOrThrow({ where: { id: row.customerId } }), tx.tender.findUniqueOrThrow({ where: { name: "Cash", active: true } }),
      ]);
      saleId = randomUUID();
      const taxPaisa = row.totalPaisa - row.pricePaisa * BigInt(row.quantity);
      const sale = await tx.sale.create({ data: { id: saleId, receiptNumber: `UC-${saleId.toUpperCase()}`, locationId: row.locationId, cashierId: manager.actorId,
        shiftId: shift.id, customerPhone: customer.phone, totalPaisa: row.totalPaisa, discountPaisa: 0n, taxPaisa, fiscalFeePaisa: 0n,
        lines: { create: { variantId: row.variantId, description: row.description, quantity: row.quantity, unitPricePaisa: row.pricePaisa,
          unitCostPaisa: row.costPaisa, discountPaisa: 0n, taxBasisPoints: row.taxBasisPoints, taxPaisa, pctCode: row.pctCode } },
        payments: { create: [{ tenderId: BAYANA_TENDER_ID, amountPaisa: row.depositPaisa, reference: row.id },
          { tenderId: cash.id, amountPaisa: row.totalPaisa - row.depositPaisa, receivedPaisa: row.totalPaisa - row.depositPaisa }] },
      }, include: { lines: true } });
      await tx.stockMovement.create({ data: { ...stock, quantity: -row.quantity, type: "SALE", saleLineId: sale.lines[0].id } });
    }
    await tx.layaway.update({ where: { id }, data: { status: mode === "collect" ? "COLLECTED" : "CANCELLED", saleId } });
    await tx.auditEntry.create({ data: { ...manager, subject: id, action: mode === "collect" ? "BAYANA_COLLECTED" : "BAYANA_CANCELLED", detail: { saleId } } });
    return saleId;
  }, { isolationLevel: "Serializable" });
}
