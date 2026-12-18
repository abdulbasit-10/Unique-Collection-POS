import { database } from "../../prisma/client";
import type { Prisma } from "../../prisma/generated/client";
import { field, InventoryError, type Manager } from "./inventory";
import { parseHundredths } from "../checkout/model";

export async function promotionRules(locationId: string, from = new Date(), client: Pick<Prisma.TransactionClient, "promotion"> = database) {
  const rules = await client.promotion.findMany({ where: { locationId, active: true, endsAt: { gt: from } } });
  return rules.map((rule) => ({ ...rule, value: Number(rule.value), startsAt: +rule.startsAt, endsAt: +rule.endsAt }));
}

function karachiDay(input: string) {
  const utc = new Date(`${input}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input) || !Number.isFinite(+utc) || utc.toISOString().slice(0, 10) !== input) throw new InventoryError("Enter valid promotion dates.");
  return new Date(+utc - 5 * 3_600_000);
}

export async function createPromotion(manager: Manager, data: FormData) {
  const name = field(data, "name"), selection = field(data, "target", 150);
  const divider = selection.indexOf(":"), scope = selection.slice(0, divider), target = selection.slice(divider + 1);
  const kind = field(data, "kind"), raw = field(data, "value");
  const freeUnits = kind === "bogo" ? Number(field(data, "free units")) : null;
  const amount = kind === "bogo" ? Number(raw) : parseHundredths(raw);
  const startsAt = karachiDay(field(data, "start", 10));
  const endsAt = new Date(+karachiDay(field(data, "end", 10)) + 86_400_000);
  if (!target || !amount || !["percent", "fixed", "bogo"].includes(kind) || (kind === "percent" && amount > 10000) || startsAt >= endsAt ||
      (kind === "bogo" && (!Number.isInteger(amount) || amount < 1 || amount > 100 || !freeUnits || !Number.isInteger(freeUnits) || freeUnits < 1 || freeUnits > 100))) {
    throw new InventoryError("Check the promotion amount and dates.");
  }
  await database.$transaction(async (tx) => {
    const exists = scope === "category" ? await tx.category.findUnique({ where: { id: target } }) :
      scope === "brand" ? await tx.brand.findUnique({ where: { id: target } }) :
      scope === "collection" ? await tx.collection.findUnique({ where: { id: target } }) :
      scope === "season" ? await tx.collection.findFirst({ where: { season: target } }) :
      scope === "article" ? await tx.article.findUnique({ where: { id: target } }) : null;
    if (!exists) throw new InventoryError("Promotion target is unavailable.");
    const rule = await tx.promotion.create({ data: { locationId: manager.locationId, name, scope, target, kind, value: BigInt(amount), freeUnits, startsAt, endsAt } });
    await tx.auditEntry.create({ data: { ...manager, subject: rule.id, action: "PROMOTION_CREATED", detail: { name } } });
  });
}
