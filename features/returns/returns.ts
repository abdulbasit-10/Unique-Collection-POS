import { database } from "../../prisma/client";
import { Prisma } from "../../prisma/generated/client";
import { decimal, field, InventoryError } from "../inventory/inventory";
import { issueCredit } from "../payments/store-credit";
import { STORE_CREDIT_TENDER, isCustomerCredit, isStoreCredit } from "../payments/tender";
import { BAYANA_TENDER_ID } from "../inventory/layaway";

type Operator = { locationId: string; actorId: string; mayOverride: boolean };

const elapsedDays = (from: Date) => (Date.now() - from.getTime()) / 86_400_000;
const roundedShare = (amount: bigint, part: bigint, whole: bigint) => (amount * part + whole / 2n) / whole;

/** Refunds selected, previously sold quantities and restores each to its chosen stock condition. */
export async function postReturn(operator: Operator, data: FormData, operation: "return" | "void" = "return", offline?: {
  shiftId: string; recordedAt: Date; amountPaisa: bigint; fingerprint: string;
}) {
  const voiding = operation === "void";
  if (voiding && !operator.mayOverride) throw new InventoryError("A manager or owner must void a sale.");
  const receipt = field(data, "receipt").toUpperCase();
  const id = field(data, "return ID");
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new InventoryError("Return reference is invalid.");
  const reason = field(data, "reason", 300);
  const method = voiding ? "original" : field(data, "refund method");
  if (method !== "cash" && method !== "original" && method !== "credit") throw new InventoryError("Select a refund method.");

  return database.$transaction(async (tx) => {
    const existing = await tx.saleReturn.findFirst({ where: { id, locationId: operator.locationId, actorId: operator.actorId } });
    if (existing) {
      if (offline) {
        const event = await tx.auditEntry.findFirst({ where: { action: "OFFLINE_RETURN_SYNCED", subject: id, locationId: operator.locationId } });
        if (event?.detail !== offline.fingerprint) throw new InventoryError("This offline return ID has different details.");
      }
      return existing.id;
    }
    const sale = await tx.sale.findFirst({
      where: { locationId: operator.locationId, receiptNumber: receipt },
      include: {
        lines: { include: { returns: true, variant: { include: { article: { include: { category: true } } } } } },
        payments: { include: { tender: true } },
        creditEntries: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
        returns: { include: { refunds: true } },
      },
    });
    if (!sale) throw new InventoryError("Receipt could not be found.");
    if (voiding && sale.returns.length) throw new InventoryError("This sale already has a return. Refund remaining items individually.");
    const shift = await tx.counterShift.findFirst({
      where: { locationId: operator.locationId, ...(offline ? { id: offline.shiftId, cashierId: operator.actorId } : {
        closedAt: null, ...(voiding ? { id: sale.shiftId } : { cashierId: operator.actorId }),
      }) },
    });
    if (!shift) throw new InventoryError(voiding ? "The original sale shift must still be open to void a sale." : "Open a shift before recording refunds.");
    if (offline && (offline.recordedAt < sale.createdAt || (shift.closedAt && offline.recordedAt > shift.closedAt))) {
      throw new InventoryError("The return was outside the sale or shift window.");
    }
    const items = sale.lines.flatMap((line) => {
      const quantity = voiding ? line.quantity : decimal(field(data, line.id, 20, true) || "0");
      if (quantity.isZero()) return [];
      const category = line.variant.article.category;
      const age = offline ? (offline.recordedAt.getTime() - sale.createdAt.getTime()) / 86_400_000 : elapsedDays(sale.createdAt);
      if ((!category.refundsAllowed || age > category.returnDays) && !operator.mayOverride) {
        throw new InventoryError(`Refund window or category rules require an owner or manager for ${line.description}.`);
      }
      if (category.unit === "PIECE" && !quantity.isInteger()) throw new InventoryError("Pieces must be returned in whole quantities.");
      const condition = voiding ? "SELLABLE" : field(data, `${line.id}-condition`);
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
    if (offline && totalPaisa !== offline.amountPaisa) throw new InventoryError("The refund amount changed. Review the original receipt online.");
    const previousRefunds = sale.returns.reduce((sum, item) => sum + item.totalPaisa, 0n);
    if (totalPaisa + previousRefunds > sale.totalPaisa) throw new InventoryError("Refund exceeds the original amount paid.");

    const creditTender = sale.payments.find(({ tender }) => isCustomerCredit(tender.name))?.tender;
    const charge = sale.creditEntries.find((entry) => entry.kind === "SALE");
    if (creditTender && (!charge || offline)) throw new InventoryError("This udhaar receipt must be reviewed online before refunding.");
    const debt = sale.creditEntries.reduce((sum, entry) => sum + entry.amountPaisa, 0n);
    const debtReversal = debt < totalPaisa ? debt : totalPaisa;
    const payout = totalPaisa - debtReversal;
    const tenderName = payout > 0n ? method === "cash" ? "Cash" : method === "credit" ? STORE_CREDIT_TENDER : null : null;
    const selectedTender = tenderName ? await tx.tender.findUnique({ where: { name: tenderName, active: true } }) : null;
    if (tenderName && !selectedTender) throw new InventoryError(`The ${tenderName} tender is unavailable.`);
    if (method === "credit" && totalPaisa <= 0n) throw new InventoryError("Store credit requires a positive refund amount.");
    const refunded = new Map<string, bigint>();
    for (const refund of sale.returns.flatMap((row) => row.refunds)) {
      refunded.set(refund.tenderId, (refunded.get(refund.tenderId) ?? 0n) + refund.amountPaisa);
    }
    const depositCash = sale.payments.some((payment) => payment.tenderId === BAYANA_TENDER_ID) ?
      await tx.tender.findUniqueOrThrow({ where: { name: "Cash" }, select: { id: true } }) : null;
    const paidTenders = [...sale.payments.filter(({ tender }) => !isCustomerCredit(tender.name)).map((payment) =>
      depositCash && payment.tenderId === BAYANA_TENDER_ID ? { ...payment, tenderId: depositCash.id } : payment), ...sale.creditEntries.flatMap((entry) =>
      entry.kind === "PAYMENT" && entry.tenderId ? [{ tenderId: entry.tenderId, amountPaisa: -entry.amountPaisa }] : [])];
    let outstanding = payout;
    const refunds = selectedTender ? [{ tenderId: selectedTender.id, amountPaisa: payout }] : paidTenders.flatMap((payment) => {
      if (outstanding <= 0n) return [];
      const alreadyRefunded = refunded.get(payment.tenderId) ?? 0n;
      const applied = alreadyRefunded < payment.amountPaisa ? alreadyRefunded : payment.amountPaisa;
      refunded.set(payment.tenderId, alreadyRefunded - applied);
      const available = payment.amountPaisa - applied;
      const amountPaisa = outstanding < available ? outstanding : available;
      outstanding -= amountPaisa;
      return amountPaisa ? [{ tenderId: payment.tenderId, amountPaisa }] : [];
    });
    if (!selectedTender && outstanding) throw new InventoryError("The original payment has insufficient refundable funds.");
    if (creditTender && debtReversal > 0n) refunds.push({ tenderId: creditTender.id, amountPaisa: debtReversal });

    const saved = await tx.saleReturn.create({ data: {
      id, locationId: operator.locationId, actorId: operator.actorId, saleId: sale.id,
      shiftId: shift.id, reason, totalPaisa, createdAt: offline?.recordedAt,
      lines: { create: items.map(({ variantId: _variant, rollId: _roll, ...item }) => item) },
      refunds: { create: refunds.filter((refund) => refund.amountPaisa > 0n) },
    } });
    if (charge && debtReversal > 0n) await tx.customerCreditEntry.create({ data: {
      id, customerId: charge.customerId, saleId: sale.id, shiftId: shift.id, kind: "RETURN", actorId: operator.actorId, amountPaisa: -debtReversal,
    } });
    const credit = refunds.filter((refund) => {
      const tender = selectedTender?.id === refund.tenderId ? selectedTender : sale.payments.find((payment) => payment.tenderId === refund.tenderId)?.tender;
      return isStoreCredit(tender?.name);
    }).reduce((sum, refund) => sum + refund.amountPaisa, 0n);
    if (credit > 0n) await issueCredit(tx, { returnId: saved.id }, operator.locationId, credit);
    await tx.stockMovement.createMany({ data: items.map((item) => ({
      locationId: operator.locationId, actorId: operator.actorId, reason, referenceId: saved.id,
      variantId: item.variantId, rollId: item.rollId, quantity: item.quantity,
      condition: item.condition, type: "SALE_RETURN",
    })) });
    await tx.auditEntry.create({ data: {
      locationId: operator.locationId, actorId: operator.actorId, action: voiding ? "SALE_VOIDED" : "SALE_RETURN", subject: sale.id,
      detail: { returnId: saved.id, reason, receipt },
    } });
    if (offline) await tx.auditEntry.create({ data: {
      locationId: operator.locationId, actorId: operator.actorId, action: "OFFLINE_RETURN_SYNCED", subject: id, detail: offline.fingerprint,
    } });
    return saved.id;
  }, { isolationLevel: "Serializable" });
}
