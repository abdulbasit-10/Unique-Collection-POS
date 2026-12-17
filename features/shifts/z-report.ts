import { database } from "../../prisma/client";
import { STORE_CREDIT_TENDER } from "../payments/tender";

/** Builds the tender and cash reconciliation breakdown for a closed shift. */
export async function closedShiftReport(shiftId: string, locationId: string) {
  return database.$transaction(async (tx) => {
    const sale = { shiftId, locationId };
    const [sales, returns, payments, refunds, movements, closure, unreceipted, lateSales, creditCollections] = await Promise.all([
      tx.sale.aggregate({ where: sale, _count: true, _sum: { totalPaisa: true, discountPaisa: true, taxPaisa: true } }),
      tx.saleReturn.findMany({ where: sale, select: { saleId: true, totalPaisa: true } }),
      tx.payment.groupBy({ by: ["tenderId"], where: { sale }, orderBy: { tenderId: "asc" }, _sum: { amountPaisa: true } }),
      tx.saleRefund.groupBy({ by: ["tenderId"], where: { saleReturn: sale }, orderBy: { tenderId: "asc" }, _sum: { amountPaisa: true } }),
      tx.cashMovement.findMany({ where: { shiftId }, select: { amountPaisa: true } }),
      tx.auditEntry.findFirst({ where: { locationId, subject: shiftId, action: "SHIFT_CLOSED" }, select: { detail: true } }),
      tx.unreceiptedReturn.aggregate({ where: sale, _count: true, _sum: { amountPaisa: true } }),
      tx.auditEntry.findMany({ where: { locationId, action: "OFFLINE_SALE_SYNCED", AND: [
        { detail: { path: ["shiftId"], equals: shiftId } },
        { detail: { path: ["postedAfterClose"], equals: true } },
      ] }, select: { detail: true } }),
      tx.customerCreditEntry.groupBy({ by: ["tenderId"], where: { shiftId, kind: "PAYMENT", customer: { locationId } },
        _sum: { amountPaisa: true }, orderBy: { tenderId: "asc" } }),
    ]);
    const tenderIds = [...new Set([...payments, ...refunds, ...creditCollections].flatMap((row) => row.tenderId ? [row.tenderId] : []))];
    const [tenders, voids] = await Promise.all([
      tx.tender.findMany({ where: { OR: [{ id: { in: tenderIds } }, ...(unreceipted._count ? [{ name: STORE_CREDIT_TENDER }] : [])] }, orderBy: { name: "asc" } }),
      tx.auditEntry.count({ where: { locationId, action: "SALE_VOIDED", subject: { in: returns.map((row) => row.saleId) } } }),
    ]);
    const collected = new Map(payments.map((row) => [row.tenderId, row._sum?.amountPaisa ?? 0n]));
    const refunded = new Map(refunds.map((row) => [row.tenderId, row._sum?.amountPaisa ?? 0n]));
    const creditPaid = new Map(creditCollections.map((row) => [row.tenderId, -(row._sum?.amountPaisa ?? 0n)]));
    const credit = unreceipted._sum.amountPaisa ?? 0n;
    const offlineCashAfterClose = lateSales.reduce((sum, { detail }) => {
      if (!detail || typeof detail !== "object" || Array.isArray(detail) || typeof detail.amountPaisa !== "string" || !/^\d+$/.test(detail.amountPaisa)) return sum;
      return sum + BigInt(detail.amountPaisa);
    }, 0n);
    return {
      sales,
      refunds: returns.reduce((sum, row) => sum + row.totalPaisa, credit),
      returns: returns.length - voids + unreceipted._count,
      voids,
      offlineCashAfterClose,
      cashIn: movements.reduce((sum, row) => sum + (row.amountPaisa > 0n ? row.amountPaisa : 0n), 0n),
      cashOut: movements.reduce((sum, row) => sum + (row.amountPaisa < 0n ? -row.amountPaisa : 0n), 0n),
      tenders: tenders.map(({ id, name }) => ({ id, name, collected: collected.get(id) ?? 0n, refunded: (refunded.get(id) ?? 0n) + (name === STORE_CREDIT_TENDER ? credit : 0n) })),
      udhaarCollections: tenders.flatMap(({ id, name }) => creditPaid.has(id) ? [{ id, name, amount: creditPaid.get(id) ?? 0n }] : []),
      denominations: closure?.detail,
    };
  }, { isolationLevel: "RepeatableRead" });
}
