import { database } from "../../prisma/client";
import { STORE_CREDIT_TENDER } from "../payments/tender";

type SalesEntry = { group: string; revenue: bigint; cost: bigint; discount: bigint; refund: bigint; quantity: number };
type Group = "brand" | "category" | "article";

/** Returns location-scoped sales, returns, tender totals and stock for an inclusive Karachi date range. */
export async function reportData(locationId: string, startAt: Date, endAt: Date, group: Group) {
  const date = { gte: startAt, lt: endAt };
  const [sold, returned, payments, refunds, noReceiptCredits, variants, stock, shift, attributed, staff] = await database.$transaction([
    database.saleLine.findMany({
      where: { sale: { locationId, createdAt: date } },
      include: { variant: { include: { article: { include: { brand: true, category: true } } } } },
    }),
    database.saleReturnLine.findMany({
      where: { saleReturn: { locationId, createdAt: date } },
      include: { saleLine: { include: { variant: { include: { article: { include: { brand: true, category: true } } } } } } },
    }),
    database.payment.findMany({ where: { sale: { locationId, createdAt: date } }, include: { tender: true,
      sale: { select: { cashierId: true, salespersonId: true } } } }),
    database.saleRefund.findMany({ where: { saleReturn: { locationId, createdAt: date } }, include: { tender: true } }),
    database.unreceiptedReturn.aggregate({ where: { locationId, createdAt: date }, _sum: { amountPaisa: true } }),
    database.variant.findMany({ where: { active: true }, include: { article: { include: { brand: true, category: true, collection: true } } } }),
    database.stockMovement.groupBy({
      by: ["variantId"], orderBy: { variantId: "asc" }, where: { locationId, condition: "SELLABLE" }, _sum: { quantity: true },
    }),
    database.counterShift.aggregate({
      where: { locationId, closedAt: date }, _sum: { countedPaisa: true, expectedPaisa: true },
    }),
    database.sale.groupBy({ by: ["salespersonId"], where: { locationId, createdAt: date, salespersonId: { not: null } },
      _count: { _all: true }, _sum: { totalPaisa: true }, orderBy: { salespersonId: "asc" } }),
    database.staffAccount.findMany({ select: { id: true, displayName: true } }),
  ], { isolationLevel: "RepeatableRead" });

  const sales = new Map<string, SalesEntry>();
  function entry(article: (typeof variants)[number]["article"] | (typeof sold)[number]["variant"]["article"]) {
    const label = group === "brand" ? (article.brand?.name ?? "Unbranded")
      : group === "category" ? article.category.name : article.name;
    const key = `${group === "article" ? article.id : label}/${article.category.unit}`;
    const row = sales.get(key) ?? { group: `${label} (${article.category.unit === "METER" ? "m" : "pcs"})`, revenue: 0n, cost: 0n, discount: 0n, refund: 0n, quantity: 0 };
    sales.set(key, row);
    return row;
  }
  const moneyFor = (price: bigint, quantity: number) => (price * BigInt(quantity) + 50n) / 100n;
  for (const line of sold) {
    const row = entry(line.variant.article);
    const quantity = line.quantity.mul(100).toNumber();
    row.quantity += quantity;
    row.revenue += moneyFor(line.unitPricePaisa, quantity) - line.discountPaisa;
    row.discount += line.discountPaisa;
    row.cost += moneyFor(line.unitCostPaisa, quantity);
  }
  for (const item of returned) {
    const row = entry(item.saleLine.variant.article);
    const quantity = item.quantity.mul(100).toNumber();
    row.quantity -= quantity;
    row.refund += item.amountPaisa;
    if (item.condition === "SELLABLE") row.cost -= moneyFor(item.saleLine.unitCostPaisa, quantity);
  }
  const tenderTotals = new Map<string, { paid: bigint; refund: bigint }>();
  for (const payment of [...payments.map((row) => ({ ...row, refund: false })), ...refunds.map((row) => ({ ...row, refund: true }))]) {
    const row = tenderTotals.get(payment.tender.name) ?? { paid: 0n, refund: 0n };
    if (payment.refund) row.refund += payment.amountPaisa;
    else row.paid += payment.amountPaisa;
    tenderTotals.set(payment.tender.name, row);
  }
  if (noReceiptCredits._sum.amountPaisa) {
    const row = tenderTotals.get(STORE_CREDIT_TENDER) ?? { paid: 0n, refund: 0n };
    row.refund += noReceiptCredits._sum.amountPaisa;
    tenderTotals.set(STORE_CREDIT_TENDER, row);
  }
  const quantities = new Map(stock.map((row) => [row.variantId, row._sum?.quantity?.mul(100).toNumber() ?? 0]));
  const balances = variants.map((variant) => {
    const quantity = quantities.get(variant.id) ?? 0;
    const article = variant.article;
    return {
      id: variant.id, articleId: article.id, sku: variant.sku, article: article.name, category: article.category.name,
      brand: article.brand?.name ?? "", collection: article.collection?.name ?? "", unit: article.category.unit,
      quantity, reorder: article.reorderLevel.mul(100).toNumber(),
      retail: moneyFor(article.retailPricePaisa, quantity), cost: moneyFor(article.costPricePaisa, quantity),
    };
  });
  const articleStock = new Map<string, number>();
  for (const row of balances) articleStock.set(row.articleId, (articleStock.get(row.articleId) ?? 0) + row.quantity);
  const staffNames = new Map(staff.map(({ id, displayName }) => [id, displayName]));
  const staffTenders = new Map<string, { staff: string; tender: string; receipts: Set<string>; amount: bigint }>();
  for (const payment of payments) {
    const staffId = payment.sale.salespersonId ?? payment.sale.cashierId;
    const key = `${staffId}/${payment.tenderId}`;
    const row = staffTenders.get(key) ?? { staff: staffNames.get(staffId) ?? "Former staff", tender: payment.tender.name, receipts: new Set(), amount: 0n };
    row.receipts.add(payment.saleId);
    row.amount += payment.amountPaisa;
    staffTenders.set(key, row);
  }
  return {
    sales: [...sales.values()], tenders: [...tenderTotals.entries()],
    balances: balances.map((row) => ({ ...row, low: (articleStock.get(row.articleId) ?? 0) <= row.reorder })),
    cashVariance: (shift._sum.countedPaisa ?? 0n) - (shift._sum.expectedPaisa ?? 0n),
    staffTenders: [...staffTenders.values()].map((row) => ({ ...row, receipts: row.receipts.size }))
      .sort((a, b) => a.staff.localeCompare(b.staff) || a.tender.localeCompare(b.tender)),
    salespeople: attributed.map((row) => ({ name: staffNames.get(row.salespersonId ?? "") ?? "Former staff",
      receipts: typeof row._count === "object" ? row._count._all ?? 0 : 0,
      collectedPaisa: row._sum?.totalPaisa ?? 0n })).sort((a, b) => a.name.localeCompare(b.name)),
  };
}
