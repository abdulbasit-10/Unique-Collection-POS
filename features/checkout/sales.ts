import { Prisma } from "../../prisma/generated/client";
import { verifyPassword } from "../access/password";
import { discountAmount, type Discount, noDiscount, pricedLines } from "./pricing";
import { database } from "../../prisma/client";
import { redeemCredit, StoreCreditError, voucherReference } from "../payments/store-credit";
import { isCustomerCredit, isStoreCredit } from "../payments/tender";
import { chargeCustomerCredit, CreditError } from "../customers/credit";
import { customerPhoneKey } from "./customer-phone";
import { promotionRules } from "../inventory/promotion-rules";
import { bestPromotion } from "./promotions";
import { may } from "../access/permissions";

type SaleItem = { variantId: string; rollId: string | null; quantity: number; discount?: Discount };
type SalePayment = { tenderId: string; amount: number; reference: string | null; received: number | null };
type SaleInput = { id: string; items: SaleItem[]; payments: SalePayment[]; discount: Discount; customerPhone: string | null; salespersonId?: string | null; approval: { username: string; pin: string } | null };
type Counter = { locationId: string; cashierId: string };

export class SaleError extends Error {}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function identifier(value: unknown): value is string {
  return typeof value === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(value);
}

function positiveInteger(value: unknown, max: number): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= max;
}

function readDiscount(value: unknown): Discount {
  if (value == null) return noDiscount;
  if (!record(value) || (value.kind !== "fixed" && value.kind !== "percent") ||
    !(value.value === 0 || positiveInteger(value.value, value.kind === "percent" ? 10_000 : 999_999_999_999))) {
    throw new SaleError("Invalid discount.");
  }
  return { kind: value.kind, value: value.value };
}

/** Validates the untrusted checkout payload before opening a transaction. */
export function readSale(value: unknown): SaleInput {
  if (!record(value) || typeof value.id !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value.id) ||
      !Array.isArray(value.items) || !value.items.length || value.items.length > 100 ||
      !Array.isArray(value.payments) || !value.payments.length || value.payments.length > 10) {
    throw new SaleError("Invalid sale details.");
  }

  const items = value.items.map((item: unknown): SaleItem => {
    if (!record(item) || !identifier(item.variantId) || !(item.rollId === null || identifier(item.rollId)) ||
        !positiveInteger(item.quantity, 9_999_999_999)) throw new SaleError("Invalid sale item.");
    return { variantId: item.variantId, rollId: item.rollId, quantity: item.quantity, discount: readDiscount(item.discount) };
  });
  if (new Set(items.map(({ variantId, rollId }) => `${variantId}/${rollId ?? ""}`)).size !== items.length) {
    throw new SaleError("Each item or fabric roll can appear once per sale.");
  }

  const payments = value.payments.map((payment: unknown): SalePayment => {
    if (!record(payment) || !identifier(payment.tenderId) || !positiveInteger(payment.amount, 999_999_999_999)) {
      throw new SaleError("Invalid payment.");
    }
    const reference = typeof payment.reference === "string" ? payment.reference.trim() : "";
    if (reference.length > 100 || (payment.received != null && !positiveInteger(payment.received, 999_999_999_999))) {
      throw new SaleError("Invalid tender reference or cash amount.");
    }
    return { tenderId: payment.tenderId, amount: payment.amount, reference: reference || null, received: payment.received ?? null };
  });
  const discount = readDiscount(value.discount);

  const submittedPhone = typeof value.customerPhone === "string" ? value.customerPhone.trim() : "";
  const customerPhone = submittedPhone.length <= 24 ? customerPhoneKey(submittedPhone) : null;
  if (submittedPhone && !customerPhone) throw new SaleError("Enter a valid customer phone.");
  let approval: SaleInput["approval"] = null;
  if (value.approval != null) {
    const item = value.approval;
    if (!record(item) || typeof item.username !== "string" || !/^[a-z0-9._-]{1,60}$/.test(item.username) ||
        typeof item.pin !== "string" || !/^\d{6}$/.test(item.pin)) throw new SaleError("Enter the approver username and six-digit PIN.");
    approval = { username: item.username, pin: item.pin };
  }
  const salespersonId = value.salespersonId == null || value.salespersonId === "" ? null : value.salespersonId;
  if (salespersonId !== null && (typeof salespersonId !== "string" || !/^[0-9a-f-]{36}$/i.test(salespersonId))) {
    throw new SaleError("Choose a valid salesperson.");
  }
  return { id: value.id, items, payments, discount, customerPhone: customerPhone || null, salespersonId, approval };
}

async function priceItem(tx: Prisma.TransactionClient, locationId: string, item: SaleItem) {
  const variant = await tx.variant.findUnique({
    where: { id: item.variantId, active: true },
    include: { article: { include: { category: true, collection: true } } },
  });
  if (!variant) throw new SaleError("An item is no longer available.");

  if (variant.article.category.unit === "METER") {
    const roll = item.rollId && await tx.fabricRoll.findFirst({
      where: { id: item.rollId, variantId: item.variantId, locationId },
    });
    if (!roll) throw new SaleError("Select an available fabric roll.");
  } else if (item.rollId || item.quantity % 100 !== 0) {
    throw new SaleError("Piece items require a whole quantity.");
  }

  const quantity = new Prisma.Decimal(item.quantity).div(100);
  const balance = await tx.stockMovement.aggregate({
    where: { locationId, variantId: item.variantId, rollId: item.rollId, condition: "SELLABLE" },
    _sum: { quantity: true },
  });
  if (!balance._sum.quantity?.gte(quantity)) throw new SaleError(`Insufficient stock for ${variant.article.name}.`);

  const price = variant.article.retailPricePaisa;
  if (price < 0n) throw new SaleError("An item has an invalid price.");
  return {
    variantId: item.variantId,
    rollId: item.rollId,
    quantity,
    description: variant.article.name,
    unitPricePaisa: price,
    unitCostPaisa: variant.article.costPricePaisa,
    taxBasisPoints: variant.article.taxBasisPoints,
    pctCode: variant.article.pctCode,
    promotionTarget: { category: variant.article.categoryId, article: variant.article.id, brand: variant.article.brandId ?? undefined, collection: variant.article.collectionId ?? undefined, season: variant.article.collection?.season },
    subtotal: (price * BigInt(item.quantity) + 50n) / 100n,
  };
}

const failedApprovals = new Map<string, { count: number; until: number }>();

async function approveDiscount(tx: Prisma.TransactionClient, input: SaleInput, cashierId: string, discounts: { subtotal: bigint; amount: bigint }[]) {
  const configured = Number(process.env.POS_DISCOUNT_LIMIT_PERCENT ?? 10);
  const limit = Number.isInteger(configured) && configured >= 0 && configured <= 100 ? configured : 10;
  if (!discounts.some(({ subtotal, amount }) => amount * 100n > subtotal * BigInt(limit))) return null;
  if (!input.approval) throw new SaleError(`Discounts over ${limit}% require a manager or owner PIN.`);
  const now = Date.now();
  const previous = failedApprovals.get(cashierId);
  if (previous && previous.until > now && previous.count >= 5) throw new SaleError("PIN approval is locked for 15 minutes.");
  const approver = await tx.staffAccount.findUnique({ where: {
    username: input.approval.username, active: true, role: { in: ["OWNER", "MANAGER"] },
  } });
  if (!approver?.pinHash || !may(approver.role, "discountApproval") || !verifyPassword(input.approval.pin, approver.pinHash)) {
    failedApprovals.set(cashierId, { count: previous && previous.until > now ? previous.count + 1 : 1, until: now + 900_000 });
    throw new SaleError("Approval PIN is invalid.");
  }
  failedApprovals.delete(cashierId);
  return approver.id;
}

/** Saves a retryable checkout and decrements its stock in one serializable transaction. */
export async function saveSale(input: SaleInput, counter: Counter) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await database.$transaction(async (tx) => {
        const existing = await tx.sale.findUnique({ where: { id: input.id }, include: { lines: true, payments: { include: { storeCredit: { select: { id: true } } } } } });
        if (existing) {
          if (existing.locationId !== counter.locationId || existing.cashierId !== counter.cashierId) {
            throw new SaleError("Sale reference is already in use.");
          }
          const previousItems = existing.lines.map((line) =>
            [line.variantId, line.rollId, line.quantity.mul(100).toNumber()]);
          const currentItems = input.items.map((item) => [item.variantId, item.rollId, item.quantity]);
          const previousPayments = existing.payments.map((payment) => [payment.tenderId, Number(payment.amountPaisa), payment.reference, payment.receivedPaisa === null ? null : Number(payment.receivedPaisa)]);
          const creditTenders = new Set(existing.payments.filter((payment) => payment.storeCredit).map((payment) => payment.tenderId));
          const currentPayments = input.payments.map((payment) => [payment.tenderId, payment.amount,
            payment.reference && creditTenders.has(payment.tenderId) ? voucherReference(payment.reference) : payment.reference, payment.received]);
          const signature = (rows: (string | number | null)[][]) =>
            JSON.stringify(rows.map((row) => JSON.stringify(row)).sort());
          if (signature(previousItems) !== signature(currentItems) ||
              signature(previousPayments) !== signature(currentPayments) || customerPhoneKey(existing.customerPhone ?? "") !== input.customerPhone ||
              existing.salespersonId !== (input.salespersonId ?? null)) {
            throw new SaleError("Sale reference was already used for different details.");
          }
          const savedLines = input.items.map((item) => existing.lines.find((line) =>
            line.variantId === item.variantId && line.rollId === item.rollId)!);
          const retryPricing = pricedLines(savedLines.map((line, index) => ({
            subtotal: (line.unitPricePaisa * BigInt(input.items[index].quantity) + 50n) / 100n,
            taxBasisPoints: line.taxBasisPoints,
            discount: input.discount.value || input.items[index].discount?.value ? input.items[index].discount : { kind: "fixed", value: Number(line.promotionPaisa) },
          })), input.discount);
          if (!retryPricing || retryPricing.lines.some((line, index) => line.discountPaisa !== savedLines[index].discountPaisa)) {
            throw new SaleError("Sale reference was already used for different discounts.");
          }
          return { receiptNumber: existing.receiptNumber };
        }

        const shift = await tx.counterShift.findFirst({
          where: { ...counter, closedAt: null },
          orderBy: { openedAt: "desc" },
        });
        if (!shift) throw new SaleError("Open a cashier shift before saving a sale.");
        if (input.salespersonId && !await tx.staffAccount.findUnique({ where: { id: input.salespersonId, active: true }, select: { id: true } })) {
          throw new SaleError("The selected salesperson is no longer active.");
        }

        const tenderIds = [...new Set(input.payments.map(({ tenderId }) => tenderId))];
        const available = await tx.tender.findMany({ where: { id: { in: tenderIds }, active: true } });
        if (available.length !== tenderIds.length) throw new SaleError("A payment method is no longer available.");
        const names = new Map(available.map(({ id, name }) => [id, name]));
        if (input.payments.filter((entry) => isCustomerCredit(names.get(entry.tenderId))).length > 1) throw new SaleError("Use one udhaar payment line per sale.");
        const vouchers = new Map<string, string>();
        for (const payment of input.payments) {
          const name = names.get(payment.tenderId);
          const cash = name === "Cash";
          if (!cash && !isCustomerCredit(name) && !payment.reference) throw new SaleError("Enter the reference for each non-cash tender.");
          if (isCustomerCredit(name) && payment.reference) throw new SaleError("Udhaar uses the customer phone as its account reference.");
          if (isStoreCredit(name) && payment.reference) {
            const reference = voucherReference(payment.reference);
            if (vouchers.has(reference)) throw new SaleError("Enter each voucher once per sale.");
            vouchers.set(reference, payment.reference);
          }
          if (payment.received !== null && (!cash || payment.received < payment.amount)) {
            throw new SaleError("Cash received must cover the allocated cash payment.");
          }
        }

        const lines = await Promise.all(input.items.map((item) => priceItem(tx, counter.locationId, item)));
        const now = Date.now();
        const rules = input.discount.value ? [] : await promotionRules(counter.locationId, new Date(now), tx);
        const promotions = lines.map((line, index) => input.items[index].discount?.value ? { id: "", amount: 0n } : bestPromotion(rules, line.promotionTarget, line.subtotal, now,
          line.rollId ? 0 : input.items[index].quantity / 100));
        const pricing = pricedLines(lines.map((line, index) => ({ ...line, discount: promotions[index].amount > 0n ? { kind: "fixed", value: Number(promotions[index].amount) } : input.items[index].discount })), input.discount);
        if (!pricing) throw new SaleError("Discount exceeds the subtotal.");
        const totalPaisa = pricing.total;
        const taxPaisa = pricing.lines.reduce((sum, line) => sum + line.taxPaisa, 0n);
        const paid = input.payments.reduce((sum, payment) => sum + BigInt(payment.amount), 0n);
        if (totalPaisa !== paid) throw new SaleError("Payment must match the current total. Refresh prices before retrying.");

        const discountApprovedBy = await approveDiscount(tx, input, counter.cashierId, [
          { subtotal: pricing.subtotal, amount: pricing.discountPaisa - promotions.reduce((sum, promotion) => sum + promotion.amount, 0n) },
          ...lines.map((line, index) => ({ subtotal: line.subtotal, amount: discountAmount(line.subtotal, input.items[index].discount ?? noDiscount) })),
        ]);
        const sale = await tx.sale.create({
          data: {
            id: input.id,
            receiptNumber: `UC-${input.id.toUpperCase()}`,
            ...counter,
            shiftId: shift.id,
            totalPaisa,
            discountPaisa: pricing.discountPaisa,
            discountApprovedBy,
            customerPhone: input.customerPhone,
            salespersonId: input.salespersonId,
            taxPaisa,
            fiscalFeePaisa: 0n,
            lines: {
              create: lines.map(({ subtotal: _subtotal, promotionTarget: _promotionTarget, ...line }, index) => ({
                ...line, promotionPaisa: promotions[index].amount, discountPaisa: pricing.lines[index].discountPaisa, taxPaisa: pricing.lines[index].taxPaisa,
              })),
            },
            payments: {
              create: input.payments.map(({ tenderId, amount, reference, received }) => ({ tenderId, amountPaisa: BigInt(amount), reference: reference && isStoreCredit(names.get(tenderId)) ? voucherReference(reference) : reference, receivedPaisa: received === null ? null : BigInt(received) })),
            },
          },
          include: { lines: true, payments: true },
        });
        const udhaar = sale.payments.reduce((total, payment) => isCustomerCredit(names.get(payment.tenderId)) ? total + payment.amountPaisa : total, 0n);
        if (udhaar > 0n) await chargeCustomerCredit(tx, { locationId: counter.locationId, actorId: counter.cashierId }, input.customerPhone, sale.id, shift.id, udhaar);
        for (const payment of sale.payments) {
          if (!isStoreCredit(names.get(payment.tenderId))) continue;
          const code = vouchers.get(payment.reference ?? "");
          if (!code) throw new SaleError("Enter a store credit voucher.");
          await redeemCredit(tx, counter.locationId, code, payment.id, payment.amountPaisa);
        }
        if (pricing.discountPaisa > 0n) await tx.auditEntry.create({ data: {
          locationId: counter.locationId, actorId: counter.cashierId, action: "SALE_DISCOUNT", subject: sale.id,
          detail: { amountPaisa: pricing.discountPaisa.toString(), approver: discountApprovedBy, promotions: promotions.filter((row) => row.amount > 0n).map((row) => ({ id: row.id, amountPaisa: row.amount.toString() })) },
        } });
        await tx.stockMovement.createMany({
          data: sale.lines.map((line) => ({
            saleLineId: line.id,
            variantId: line.variantId,
            rollId: line.rollId,
            locationId: counter.locationId,
            quantity: line.quantity.negated(),
            type: "SALE",
            actorId: counter.cashierId,
          })),
        });
        return { receiptNumber: sale.receiptNumber };
      }, { isolationLevel: "Serializable" });
    } catch (error) {
      if (error instanceof StoreCreditError || error instanceof CreditError) throw new SaleError(error.message);
      if (attempt >= 3 || !(error instanceof Prisma.PrismaClientKnownRequestError) ||
          !["P2034", "P2002"].includes(error.code)) throw error;
    }
  }
}
