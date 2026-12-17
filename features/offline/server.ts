import { database } from "../../prisma/client";
import { Prisma } from "../../prisma/generated/client";
import { loadCatalogue } from "../checkout/catalogue";
import type { Product } from "../checkout/model";
import { readSale, SaleError } from "../checkout/sales";
import { isCustomerCredit, isStoreCredit } from "../payments/tender";
import { cachedReturnReceipts } from "./offline-returns";

export type OfflineCounter = { locationId: string; counterId: string; cashierId: string };
export const receiptFor = (permit: string, number: number) => `OFF-${permit.toUpperCase()}-${String(number).padStart(5, "0")}`;
const itemKey = (variantId: string, rollId: string | null) => `${variantId}/${rollId ?? ""}`;
const permitHours = 16;

/** Freezes catalogue prices, stock and the active cash shift for a registered counter. */
export async function prepareOffline(counter: OfflineCounter) {
  const [{ products, location }, shift, availableTenders, returnReceipts, returnCategories] = await Promise.all([
    loadCatalogue(counter.locationId),
    database.counterShift.findFirst({ where: { locationId: counter.locationId, cashierId: counter.cashierId, closedAt: null }, orderBy: { openedAt: "desc" } }),
    database.tender.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    cachedReturnReceipts(counter.locationId),
    database.category.findMany({ select: { name: true, returnDays: true, refundsAllowed: true } }),
  ]);
  const tenders = availableTenders.filter(({ name }) => !isStoreCredit(name) && !isCustomerCredit(name));
  const cash = tenders.find((tender) => tender.name === "Cash");
  if (!shift || !cash || !location) throw new SaleError("Open a shift and enable the Cash tender before preparing offline checkout.");
  const catalogue = products.filter((product) => product.stockHundredths > 0 && Number.isSafeInteger(product.pricePaisa));
  if (!catalogue.length && !returnReceipts.some(({ lines }) => lines.length)) {
    throw new SaleError("Add sellable stock or complete an eligible sale before preparing the offline counter.");
  }
  const issuedAt = new Date();
  const expiresAt = new Date(issuedAt.getTime() + permitHours * 3_600_000);
  const permit = await database.offlinePermit.create({
    data: { ...counter, shiftId: shift.id, tenderId: cash.id, issuedAt, expiresAt, catalogue, tenders },
    select: { id: true, issuedAt: true, expiresAt: true, tenderId: true },
  });
  return { ...permit, location, products: catalogue, tenders, returnReceipts, returnCategories,
    creditAvailable: availableTenders.some(({ name }) => isStoreCredit(name)), scope: `${counter.counterId}/${counter.cashierId}` };
}

/** Posts a settled offline sale at its prepared prices. Negative stock becomes an audited exception. */
export async function syncOffline(counter: OfflineCounter, raw: unknown) {
  if (!raw || typeof raw !== "object") throw new SaleError("Invalid offline receipt.");
  const packet = raw as Record<string, unknown>;
  const { permitId, sequence, recordedAt } = packet;
  if (typeof permitId !== "string" || !/^[a-f0-9-]{36}$/.test(permitId) || typeof sequence !== "number" ||
      !Number.isSafeInteger(sequence) || sequence < 1 || sequence > 99999 || typeof recordedAt !== "string") {
    throw new SaleError("Invalid offline receipt sequence.");
  }
  const sale = readSale(packet.sale);
  if (sale.discount.value || sale.customerPhone || sale.salespersonId || sale.approval || sale.items.some((item) => item.discount?.value) ||
      sale.payments.length !== 1) throw new SaleError("Offline checkout accepts one payment method without customer details or discounts.");
  const occurred = new Date(recordedAt);
  const receiptNumber = receiptFor(permitId, sequence);

  for (let attempt = 0; ; attempt++) {
    try {
      return await database.$transaction(async (tx) => {
        const permit = await tx.offlinePermit.findFirst({ where: { id: permitId, ...counter } });
        if (!permit) throw new SaleError("This offline queue belongs to another cashier or device.");
        if (!Number.isFinite(occurred.getTime()) || occurred < permit.issuedAt ||
            occurred > permit.expiresAt || occurred.getTime() > Date.now() + 60_000) {
          throw new SaleError("Receipt time is outside the offline checkout window.");
        }
        const existing = await tx.sale.findUnique({ where: { receiptNumber }, include: { lines: true, payments: true } });
        const payment = sale.payments[0];
        if (existing) {
          const matches = existing.id === sale.id && existing.lines.length === sale.items.length &&
            sale.items.every((item) => existing.lines.some((line) => line.variantId === item.variantId && line.rollId === item.rollId && line.quantity.mul(100).eq(item.quantity))) &&
            existing.payments.length === 1 && existing.payments[0].tenderId === payment.tenderId &&
            existing.payments[0].amountPaisa === BigInt(payment.amount) &&
            existing.payments[0].reference === payment.reference &&
            existing.payments[0].receivedPaisa === (payment.received === null ? null : BigInt(payment.received));
          if (!matches) throw new SaleError("Receipt number was already used for different details.");
          return { receiptNumber };
        }
        if (permit.nextNumber !== sequence) throw new SaleError("Sync the earlier offline receipt first.");
        const allowedTenders = permit.tenders as unknown as { id: string; name: string }[];
        const tender = allowedTenders.find(({ id }) => id === payment.tenderId);
        const cashPayment = payment.tenderId === permit.tenderId;
        if (!tender || (cashPayment ? payment.reference !== null || (payment.received ?? payment.amount) < payment.amount : !payment.reference || payment.received !== null)) {
          throw new SaleError("Use prepared cash or record a non-cash tender with its payment reference.");
        }

        const shift = await tx.counterShift.findFirst({ where: { id: permit.shiftId, locationId: counter.locationId, cashierId: counter.cashierId } });
        if (!shift || (shift.closedAt && occurred > shift.closedAt)) throw new SaleError("The receipt was recorded after its cash shift closed.");
        const catalogue = new Map((permit.catalogue as unknown as Product[]).map((item) => [itemKey(item.variantId, item.rollId), item]));
        const lines = await Promise.all(sale.items.map(async (item) => {
          const snapshot = catalogue.get(itemKey(item.variantId, item.rollId));
          if (!snapshot || item.quantity > snapshot.stockHundredths || (snapshot.unit === "PIECE" && item.quantity % 100 !== 0)) {
            throw new SaleError("An item or quantity is outside the prepared catalogue.");
          }
          const current = await tx.variant.findUnique({ where: { id: item.variantId }, include: { article: true } });
          if (!current) throw new SaleError("An offline SKU no longer exists. Ask a manager to review the receipt.");
          const where = { locationId: counter.locationId, variantId: item.variantId, rollId: item.rollId, condition: "SELLABLE" as const };
          const [balance, spent] = await Promise.all([
            tx.stockMovement.aggregate({ where, _sum: { quantity: true } }),
            tx.stockMovement.aggregate({ where: { ...where, type: "SALE", referenceId: permit.id }, _sum: { quantity: true } }),
          ]);
          const quantity = new Prisma.Decimal(item.quantity).div(100);
          if (quantity.sub(spent._sum.quantity ?? 0).mul(100).gt(snapshot.stockHundredths)) throw new SaleError("The prepared quantity for this item has already been sold.");
          const after = (balance._sum.quantity ?? new Prisma.Decimal(0)).sub(quantity);
          const unitPricePaisa = BigInt(snapshot.pricePaisa);
          const subtotal = (unitPricePaisa * BigInt(item.quantity) + 50n) / 100n;
          const taxPaisa = (subtotal * BigInt(snapshot.taxBasisPoints) + 5000n) / 10_000n;
          return { variantId: item.variantId, rollId: item.rollId, description: snapshot.name, quantity,
            unitPricePaisa, unitCostPaisa: current.article.costPricePaisa, discountPaisa: 0n,
            taxBasisPoints: snapshot.taxBasisPoints, taxPaisa, pctCode: current.article.pctCode, subtotal, after };
        }));
        const taxPaisa = lines.reduce((sum, line) => sum + line.taxPaisa, 0n);
        const totalPaisa = taxPaisa + lines.reduce((sum, line) => sum + line.subtotal, 0n);
        if (totalPaisa !== BigInt(payment.amount)) throw new SaleError("Offline payment does not match prepared prices.");

        const saved = await tx.sale.create({ data: {
          id: sale.id, receiptNumber, locationId: counter.locationId, cashierId: counter.cashierId, shiftId: shift.id,
          createdAt: occurred, totalPaisa, taxPaisa, fiscalFeePaisa: 0n, discountPaisa: 0n,
          lines: { create: lines.map(({ subtotal: _subtotal, after: _after, ...line }) => line) },
          payments: { create: { tenderId: payment.tenderId, amountPaisa: totalPaisa, reference: payment.reference, receivedPaisa: payment.received === null ? null : BigInt(payment.received) } },
        }, include: { lines: true } });
        await tx.stockMovement.createMany({ data: saved.lines.map((line) => ({
          locationId: counter.locationId, actorId: counter.cashierId, variantId: line.variantId, rollId: line.rollId,
          saleLineId: line.id, quantity: line.quantity.negated(), type: "SALE", referenceId: permit.id,
        })) });
        await tx.offlinePermit.update({ where: { id: permit.id }, data: { nextNumber: { increment: 1 } } });
        const audit = { locationId: counter.locationId, actorId: counter.cashierId, subject: saved.id };
        await tx.auditEntry.create({ data: { ...audit, action: "OFFLINE_SALE_SYNCED", detail: {
          receiptNumber, shiftId: shift.id, postedAfterClose: Boolean(shift.closedAt), amountPaisa: (cashPayment ? totalPaisa : 0n).toString(),
        } } });
        for (const line of lines.filter((line) => line.after.lt(0))) {
          await tx.auditEntry.create({ data: { ...audit, action: "OFFLINE_STOCK_EXCEPTION", detail: {
            receiptNumber, variantId: line.variantId, rollId: line.rollId, item: line.description, balance: line.after.toFixed(2),
          } } });
        }
        return { receiptNumber };
      }, { isolationLevel: "Serializable" });
    } catch (error) {
      if (attempt >= 3 || !(error instanceof Prisma.PrismaClientKnownRequestError) || !["P2034", "P2002"].includes(error.code)) throw error;
    }
  }
}
