import { may } from "../access/permissions";
import { database } from "../../prisma/client";
import { decimal, field, InventoryError } from "../inventory/inventory";
import { parseHundredths } from "../checkout/model";
import { issueCredit } from "../payments/store-credit";
import { STORE_CREDIT_TENDER } from "../payments/tender";

/** Records an approved no-receipt return, its stock adjustment, and a credit voucher together. */
export async function postUnreceiptedReturn(operator: { locationId: string; actorId: string; role: string }, data: FormData) {
  if (!may(operator.role, "returnOverrides")) throw new InventoryError("Only a manager or owner may approve a return without a receipt.");
  const id = field(data, "return ID");
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) throw new InventoryError("Return reference is invalid.");
  const [variantId, rollId = "", ...extra] = field(data, "item", 160).split("/");
  if (!variantId || extra.length) throw new InventoryError("Select an item or fabric roll.");
  const quantity = decimal(field(data, "quantity"), false);
  const condition = field(data, "condition");
  if (condition !== "SELLABLE" && condition !== "DAMAGED") throw new InventoryError("Select a stock condition.");
  const reason = field(data, "reason", 300);
  const value = parseHundredths(field(data, "credit amount"));
  if (!value) throw new InventoryError("Enter a positive credit amount.");
  const amountPaisa = BigInt(value);

  return database.$transaction(async (tx) => {
    const existing = await tx.unreceiptedReturn.findUnique({ where: { id } });
    if (existing) {
      if (existing.locationId !== operator.locationId || existing.approvedBy !== operator.actorId ||
          existing.variantId !== variantId || existing.rollId !== (rollId || null) || !existing.quantity.eq(quantity) ||
          existing.condition !== condition || existing.reason !== reason || existing.amountPaisa !== amountPaisa) {
        throw new InventoryError("This return reference was used with different details.");
      }
      return id;
    }
    const shift = await tx.counterShift.findFirst({ where: { locationId: operator.locationId, cashierId: operator.actorId, closedAt: null } });
    if (!shift) throw new InventoryError("Open your cash shift before approving this return.");
    const tender = await tx.tender.findUnique({ where: { name: STORE_CREDIT_TENDER, active: true } });
    if (!tender) throw new InventoryError("The store credit tender is unavailable.");
    const variant = await tx.variant.findUnique({ where: { id: variantId, active: true }, include: { article: { include: { category: true } } } });
    if (!variant) throw new InventoryError("The selected item is unavailable.");
    if (variant.article.category.unit === "PIECE") {
      if (rollId || !quantity.isInteger()) throw new InventoryError("Enter whole pieces for this item.");
    } else if (!rollId || !await tx.fabricRoll.findFirst({ where: { id: rollId, variantId, locationId: operator.locationId } })) {
      throw new InventoryError("Select a fabric roll from this store.");
    }
    const maximum = (variant.article.retailPricePaisa * BigInt(quantity.mul(100).toFixed(0)) + 50n) / 100n;
    if (amountPaisa > maximum) throw new InventoryError("Credit cannot exceed the current retail value.");
    await tx.unreceiptedReturn.create({ data: {
      id, locationId: operator.locationId, shiftId: shift.id, approvedBy: operator.actorId,
      variantId, rollId: rollId || null, description: variant.article.name, quantity, condition, reason, amountPaisa,
    } });
    await tx.stockMovement.create({ data: {
      locationId: operator.locationId, actorId: operator.actorId, referenceId: id,
      variantId, rollId: rollId || null, quantity, condition, reason, type: "SALE_RETURN",
    } });
    await issueCredit(tx, { unreceiptedReturnId: id }, operator.locationId, amountPaisa);
    await tx.auditEntry.create({ data: {
      locationId: operator.locationId, actorId: operator.actorId, action: "NO_RECEIPT_RETURN_APPROVED", subject: id,
      detail: { reason, amountPaisa: amountPaisa.toString() },
    } });
    return id;
  }, { isolationLevel: "Serializable" });
}
