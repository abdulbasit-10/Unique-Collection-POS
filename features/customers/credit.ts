import { database } from "../../prisma/client";
import { Prisma } from "../../prisma/generated/client";
import { parseHundredths } from "../checkout/model";
import { field } from "../inventory/inventory";
import { isCustomerCredit, isStoreCredit } from "../payments/tender";

export class CreditError extends Error {}
type Operator = { locationId: string; actorId: string };
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

async function balance(tx: Prisma.TransactionClient, where: { customerId: string; saleId?: string }) {
  return (await tx.customerCreditEntry.aggregate({ where, _sum: { amountPaisa: true } }))._sum.amountPaisa ?? 0n;
}

/** Called inside the serializable checkout transaction. */
export async function chargeCustomerCredit(tx: Prisma.TransactionClient, operator: Operator, phone: string | null, saleId: string, shiftId: string, amountPaisa: bigint) {
  const customer = phone && await tx.customer.findUnique({ where: { locationId_phone: { locationId: operator.locationId, phone } } });
  if (!customer) throw new CreditError("Select a registered customer by phone for an udhaar sale.");
  if (await balance(tx, { customerId: customer.id }) + amountPaisa > customer.creditLimitPaisa) throw new CreditError("The sale exceeds this customer's available credit limit.");
  await tx.customerCreditEntry.create({ data: { id: saleId, customerId: customer.id, saleId, shiftId,
    actorId: operator.actorId, kind: "SALE", amountPaisa } });
}

export async function setCreditLimit(operator: Operator, data: FormData) {
  const customerId = field(data, "customer");
  const amount = parseHundredths(field(data, "credit limit", 14));
  if (amount === null) throw new CreditError("Enter a valid credit limit.");
  await database.$transaction(async (tx) => {
    const changed = await tx.customer.updateMany({ where: { id: customerId, locationId: operator.locationId }, data: { creditLimitPaisa: BigInt(amount) } });
    if (changed.count !== 1) throw new CreditError("Customer is unavailable.");
    await tx.auditEntry.create({ data: { ...operator, action: "CUSTOMER_CREDIT_LIMIT_SET", subject: customerId, detail: { amountPaisa: String(amount) } } });
  });
}

/** Applies one payment to a selected receipt, with an open shift and a real payment tender. */
export async function collectCreditPayment(operator: Operator, data: FormData) {
  const id = field(data, "payment ID"), saleId = field(data, "sale"), customerId = field(data, "customer"), tenderId = field(data, "tender");
  const amount = parseHundredths(field(data, "amount", 14));
  const reference = field(data, "reference", 100, true) || null;
  if (!amount || !uuid.test(id) || !uuid.test(saleId)) throw new CreditError("Enter a valid payment amount and receipt.");
  const amountPaisa = -BigInt(amount);
  for (let attempt = 0; ; attempt++) {
    try {
      return await database.$transaction(async (tx) => {
        const charge = await tx.customerCreditEntry.findFirst({ where: { saleId, customerId, kind: "SALE", customer: { locationId: operator.locationId } }, select: { id: true } });
        if (!charge) throw new CreditError("Udhaar receipt is unavailable.");
        const existing = await tx.customerCreditEntry.findUnique({ where: { id } });
        if (existing) {
          if (existing.kind !== "PAYMENT" || existing.saleId !== saleId || existing.customerId !== customerId || existing.actorId !== operator.actorId ||
              existing.amountPaisa !== amountPaisa || existing.tenderId !== tenderId || existing.reference !== reference) {
            throw new CreditError("This payment reference was used for different details.");
          }
          return id;
        }
        const shift = await tx.counterShift.findFirst({ where: { locationId: operator.locationId, cashierId: operator.actorId, closedAt: null } });
        if (!shift) throw new CreditError("Open a cash shift before collecting an udhaar payment.");
        const tender = await tx.tender.findUnique({ where: { id: tenderId, active: true } });
        if (!tender || isStoreCredit(tender.name) || isCustomerCredit(tender.name)) throw new CreditError("Select a cash or non-cash collection method.");
        if (tender.name !== "Cash" && !reference) throw new CreditError("Enter the non-cash payment reference.");
        if (await balance(tx, { customerId, saleId }) + amountPaisa < 0n) throw new CreditError("Payment exceeds the receipt's outstanding balance.");
        await tx.customerCreditEntry.create({ data: { id, saleId, customerId, kind: "PAYMENT", actorId: operator.actorId,
          shiftId: shift.id, tenderId, reference, amountPaisa } });
        if (tender.name === "Cash") await tx.cashMovement.create({ data: { shiftId: shift.id, actorId: operator.actorId,
          amountPaisa: -amountPaisa, reason: `Udhaar payment ${id}` } });
        return id;
      }, { isolationLevel: "Serializable" });
    } catch (error) {
      if (attempt >= 3 || !(error instanceof Prisma.PrismaClientKnownRequestError) || !["P2034", "P2002"].includes(error.code)) throw error;
    }
  }
}

export async function creditOverview(locationId: string, customerId: string) {
  const where = { customerId, customer: { locationId } };
  const [entries, open] = await database.$transaction([
    database.customerCreditEntry.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 50,
      include: { sale: { select: { receiptNumber: true } }, tender: { select: { name: true } } } }),
    database.customerCreditEntry.groupBy({ where, by: ["saleId"], _sum: { amountPaisa: true }, orderBy: { saleId: "asc" } }),
  ], { isolationLevel: "RepeatableRead" });
  const amounts = open.filter((row) => (row._sum?.amountPaisa ?? 0n) > 0n);
  const receipts = await database.sale.findMany({ where: { id: { in: amounts.map((row) => row.saleId) }, locationId },
    select: { id: true, receiptNumber: true }, orderBy: { createdAt: "asc" } });
  const bySale = new Map(amounts.map((row) => [row.saleId, row._sum?.amountPaisa ?? 0n]));
  return { entries, outstanding: amounts.reduce((sum, row) => sum + (row._sum?.amountPaisa ?? 0n), 0n),
    receipts: receipts.map((row) => ({ ...row, outstanding: bySale.get(row.id) ?? 0n })) };
}
