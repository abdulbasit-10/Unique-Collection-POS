import { database } from "../../prisma/client";

export async function outstandingCreditReport(locationId: string) {
  return database.$transaction(async (tx) => {
    const open = await tx.customerCreditEntry.groupBy({
      by: ["customerId", "saleId"], where: { customer: { locationId } },
      _sum: { amountPaisa: true }, orderBy: [{ customerId: "asc" }, { saleId: "asc" }],
    });
    const debts = open.filter((row) => (row._sum?.amountPaisa ?? 0n) > 0n);
    const [customers, sales] = await Promise.all([
      tx.customer.findMany({ where: { locationId, id: { in: [...new Set(debts.map((row) => row.customerId))] } }, select: { id: true, name: true } }),
      tx.sale.findMany({ where: { locationId, id: { in: debts.map((row) => row.saleId) } }, select: { id: true, createdAt: true } }),
    ]);
    const dates = new Map(sales.map((sale) => [sale.id, sale.createdAt]));
    const totals = new Map<string, { balance: bigint; oldest: Date; receipts: number }>();
    for (const debt of debts) {
      const date = dates.get(debt.saleId);
      if (!date) continue;
      const row = totals.get(debt.customerId) ?? { balance: 0n, oldest: date, receipts: 0 };
      row.balance += debt._sum?.amountPaisa ?? 0n;
      row.receipts++;
      if (date < row.oldest) row.oldest = date;
      totals.set(debt.customerId, row);
    }
    return customers.flatMap((customer) => {
      const row = totals.get(customer.id);
      return row ? [{ ...customer, ...row }] : [];
    }).sort((a, b) => +a.oldest - +b.oldest || a.name.localeCompare(b.name));
  }, { isolationLevel: "RepeatableRead" });
}

type StockEvent = { quantity: number; at: Date };
const day = 86_400_000;

/** Positive sellable stock is aged by stock-in date. Withdrawals consume the oldest available lot first. */
export function ageStock(events: StockEvent[], asOf: Date) {
  const lots: StockEvent[] = [];
  let next = 0, deficit = 0;
  for (const event of events) {
    if (event.quantity > 0) {
      const offset = Math.min(event.quantity, deficit);
      deficit -= offset;
      if (event.quantity > offset) lots.push({ ...event, quantity: event.quantity - offset });
      continue;
    }
    let withdrawn = -event.quantity;
    while (withdrawn && next < lots.length) {
      const used = Math.min(withdrawn, lots[next].quantity);
      lots[next].quantity -= used;
      withdrawn -= used;
      if (!lots[next].quantity) next++;
    }
    deficit += withdrawn;
  }
  const buckets = [0, 0, 0];
  for (const lot of lots.slice(next)) {
    const days = Math.floor((+asOf - +lot.at) / day);
    if (days >= 60) buckets[days >= 180 ? 2 : days >= 90 ? 1 : 0] += lot.quantity;
  }
  return buckets;
}

export async function inventoryPerformance(locationId: string, asOf = new Date()) {
  const movements = await database.stockMovement.findMany({ where: { locationId, createdAt: { lte: asOf } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: {
      variantId: true, rollId: true, quantity: true, type: true, condition: true, createdAt: true,
      variant: { select: { sku: true, article: { select: { name: true, collection: true, category: { select: { unit: true } } } } } },
      roll: { select: { reference: true } },
    },
  });
  const stocks = new Map<string, { item: string; sku: string; unit: string; collection: string; season: string; year: number | null; events: StockEvent[]; sold: number; balance: number }>();
  for (const movement of movements) {
    const key = `${movement.variantId}/${movement.rollId ?? ""}`;
    const { sku, article } = movement.variant;
    const collection = article.collection;
    const row = stocks.get(key) ?? { item: article.name, sku: movement.roll ? `${sku} / ${movement.roll.reference}` : sku,
      unit: article.category.unit, collection: collection?.name ?? "No collection", season: collection?.season ?? "—", year: collection?.year ?? null,
      events: [], sold: 0, balance: 0 };
    const quantity = movement.quantity.mul(100).toNumber();
    if (movement.condition === "SELLABLE") { row.events.push({ quantity, at: movement.createdAt }); row.balance += quantity; }
    if (["SALE", "SALE_RETURN", "WEBSITE_ORDER"].includes(movement.type)) row.sold -= quantity;
    stocks.set(key, row);
  }
  const collections = new Map<string, { collection: string; season: string; year: number | null; unit: string; sold: number; balance: number }>();
  const aging = [...stocks.values()].flatMap(({ events, ...stock }) => {
    const { collection, season, year, unit } = stock;
    const key = JSON.stringify([collection, season, year, unit]);
    const group = collections.get(key) ?? { collection, season, year, unit, sold: 0, balance: 0 };
    group.sold += stock.sold;
    group.balance += stock.balance;
    collections.set(key, group);
    const buckets = ageStock(events, asOf);
    return buckets.some((amount) => amount > 0) ? [{ ...stock, buckets }] : [];
  });
  return { aging, collections: [...collections.values()].map((row) => ({ ...row,
    sellThrough: row.sold >= 0 && row.balance >= 0 && row.sold + row.balance > 0 ? 100 * row.sold / (row.sold + row.balance) : null,
  })) };
}
