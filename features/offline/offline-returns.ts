import { createHash } from "node:crypto";
import { database } from "../../prisma/client";
import { Prisma } from "../../prisma/generated/client";
import { InventoryError } from "../inventory/inventory";
import { postReturn } from "../returns/returns";
import type { OfflineCounter } from "./server";

const day = 86_400_000;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const stockKey = (variantId: string, rollId: string | null) => `${variantId}/${rollId ?? ""}`;

export async function cachedReturnReceipts(locationId: string) {
  const sales = await database.sale.findMany({
    where: { locationId, creditEntries: { none: {} } }, orderBy: { createdAt: "desc" }, take: 100,
    select: { receiptNumber: true, createdAt: true, lines: {
      select: { variantId: true, rollId: true, description: true, quantity: true, unitPricePaisa: true, discountPaisa: true, taxPaisa: true,
        returns: { select: { quantity: true } }, variant: { select: { article: { select: { category: true } } } },
      },
    } },
  });
  return sales.map((sale) => ({ receiptNumber: sale.receiptNumber,
    lines: sale.lines.flatMap((line) => {
      const { unit, returnDays, refundsAllowed } = line.variant.article.category;
      const quantity = line.quantity.mul(100).toNumber();
      const returned = line.returns.reduce((sum, item) => sum + item.quantity.mul(100).toNumber(), 0);
      const until = sale.createdAt.getTime() + returnDays * day;
      const amount = (line.unitPricePaisa * BigInt(quantity) + 50n) / 100n - line.discountPaisa + line.taxPaisa;
      const key = stockKey(line.variantId, line.rollId);
      if (!refundsAllowed || until < Date.now() || returned >= quantity || amount <= 0n || amount > BigInt(Number.MAX_SAFE_INTEGER) ||
          sale.lines.filter((candidate) => stockKey(candidate.variantId, candidate.rollId) === key).length !== 1) return [];
      return [{ key, name: line.description, quantity, returned, unit, until, amount: Number(amount) }];
    }),
  }));
}

export async function syncOfflineReturn(counter: OfflineCounter, raw: unknown) {
  if (!raw || typeof raw !== "object") throw new InventoryError("Invalid offline return.");
  const { id, permitId, receipt, note, recordedAt, amount, items } = raw as Record<string, unknown>;
  if (typeof id !== "string" || !uuid.test(id) || typeof permitId !== "string" || !uuid.test(permitId) ||
      typeof receipt !== "string" || !/^[A-Z0-9-]{1,96}$/.test(receipt) || typeof note !== "string" || !note.trim() || note.length > 300 ||
      typeof recordedAt !== "string" || typeof amount !== "number" || !Number.isSafeInteger(amount) || amount <= 0 ||
      !Array.isArray(items) || !items.length || items.length > 100) throw new InventoryError("Invalid offline return details.");
  const occurred = new Date(recordedAt);
  const permit = await database.offlinePermit.findFirst({ where: { id: permitId, ...counter } });
  if (!permit || !Number.isFinite(+occurred) || occurred < permit.issuedAt || occurred > permit.expiresAt || +occurred > Date.now() + 60_000) {
    throw new InventoryError("This return is outside the prepared counter window.");
  }
  const sale = await database.sale.findFirst({ where: { locationId: counter.locationId, receiptNumber: receipt },
    select: { lines: { select: { id: true, variantId: true, rollId: true } } },
  });
  if (!sale) throw new InventoryError("Sync the original sale before the return.");
  const form = new FormData();
  form.set("receipt", receipt);
  form.set("return ID", id);
  form.set("reason", note.trim());
  form.set("refund method", "credit");
  const fingerprintItems = new Map<string, [number, string]>();
  for (const value of items) {
    const { key, quantity, condition } = value ?? {};
    const matching = sale.lines.filter((line) => stockKey(line.variantId, line.rollId) === key);
    if (matching.length !== 1 || fingerprintItems.has(key) || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 99999999999 ||
        (condition !== "SELLABLE" && condition !== "DAMAGED")) throw new InventoryError("Invalid return item or quantity.");
    const [line] = matching;
    fingerprintItems.set(key, [quantity, condition]);
    form.set(line.id, (quantity / 100).toFixed(2));
    form.set(`${line.id}-condition`, condition);
  }
  const fingerprint = createHash("sha256").update(JSON.stringify([
    permitId, receipt, note.trim(), occurred.toISOString(), amount, [...fingerprintItems].sort(([a], [b]) => a.localeCompare(b)),
  ])).digest("hex");
  for (let attempt = 0; ; attempt++) {
    try {
      await postReturn({ locationId: counter.locationId, actorId: counter.cashierId, mayOverride: false }, form, "return", {
        shiftId: permit.shiftId, recordedAt: occurred, amountPaisa: BigInt(amount), fingerprint,
      });
      break;
    } catch (error) {
      if (attempt >= 3 || !(error instanceof Prisma.PrismaClientKnownRequestError) || !["P2034", "P2002"].includes(error.code)) throw error;
    }
  }
  const voucher = await database.storeCreditVoucher.findUniqueOrThrow({ where: { returnId: id }, select: { code: true } });
  return { code: voucher.code };
}
