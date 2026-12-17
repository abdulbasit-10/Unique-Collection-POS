import { database } from "../../prisma/client";
import { InventoryError } from "../inventory/inventory";

function detailOf(value: unknown) {
  if (typeof value !== "object" || !value || !("variantId" in value) ||
      typeof value.variantId !== "string" || !("rollId" in value) ||
      (value.rollId !== null && typeof value.rollId !== "string")) return null;
  return value as { variantId: string; rollId: string | null; receiptNumber: string; item: string; balance: string };
}

/** Returns unresolved offline stock exceptions with their current ledger balances. */
export async function stockExceptions(locationId: string) {
  const [events, resolutions, balances] = await database.$transaction([
    database.auditEntry.findMany({ where: { locationId, action: "OFFLINE_STOCK_EXCEPTION" }, orderBy: { createdAt: "desc" } }),
    database.auditEntry.findMany({ where: { locationId, action: "OFFLINE_STOCK_RESOLVED" }, select: { subject: true } }),
    database.stockMovement.groupBy({
      by: ["variantId", "rollId"], orderBy: [{ variantId: "asc" }, { rollId: "asc" }],
      where: { locationId, condition: "SELLABLE" }, _sum: { quantity: true },
    }),
  ], { isolationLevel: "RepeatableRead" });
  const resolved = new Set(resolutions.map((row) => row.subject));
  const totals = new Map(balances.map((row) => [`${row.variantId}/${row.rollId ?? ""}`, row._sum?.quantity?.toFixed(2) ?? "0.00"]));
  return events.flatMap((event) => {
    if (resolved.has(event.id)) return [];
    const detail = detailOf(event.detail);
    if (!detail) return [];
    return [{ id: event.id, ...detail, current: totals.get(`${detail.variantId}/${detail.rollId ?? ""}`) ?? "0.00" }];
  });
}

/** Records the manager's reconciliation after stock counts or receiving restore the ledger. */
export async function reconcileStock(locationId: string, actorId: string, id: string, note: string) {
  await database.$transaction(async (tx) => {
    const event = await tx.auditEntry.findFirst({ where: { id, locationId, action: "OFFLINE_STOCK_EXCEPTION" } });
    const detail = detailOf(event?.detail);
    if (!event || !detail) throw new InventoryError("Stock exception is unavailable.");
    if (await tx.auditEntry.findFirst({ where: { locationId, subject: id, action: "OFFLINE_STOCK_RESOLVED" } })) return;
    const current = await tx.stockMovement.aggregate({
      where: { locationId, variantId: detail.variantId, rollId: detail.rollId, condition: "SELLABLE" }, _sum: { quantity: true },
    });
    if (current._sum.quantity?.lt(0)) throw new InventoryError("Correct the negative stock through receiving or an approved stock count first.");
    await tx.auditEntry.create({ data: { locationId, actorId, subject: id, action: "OFFLINE_STOCK_RESOLVED", detail: {
      note, balance: current._sum.quantity?.toFixed(2) ?? "0.00", receiptNumber: detail.receiptNumber,
    } } });
  }, { isolationLevel: "Serializable" });
}
