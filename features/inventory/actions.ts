"use server";

import { may } from "../access/permissions";
import { revalidatePath } from "next/cache";
import { database } from "../../prisma/client";
import { Prisma } from "../../prisma/generated/client";
import { staffSession } from "../access/session";
import { addVariant, convertRemnant, countStock, createArticle, editCategory, returnPurchase, field, InventoryError, receiveStock, updateArticleImages } from "./inventory";

export type ActionState = { message: string; ok: boolean };
const tasks = ["category", "brand", "collection", "article", "article images", "receive", "count", "tender", "category edit", "variant", "purchase return", "remnant"] as const;
type Task = typeof tasks[number];

export async function updateInventory(task: Task, _: ActionState, data: FormData): Promise<ActionState> {
  const session = await staffSession();
  if (!session || !may(session.staff.role, "inventory") || !tasks.includes(task)) {
    return { ok: false, message: "Inventory access requires an owner or manager." };
  }
  if (session.staff.role !== "OWNER" && !(["receive", "purchase return", "count", "remnant"] as Task[]).includes(task)) {
    return { ok: false, message: "This change requires the owner." };
  }
  const manager = { actorId: session.staff.id, locationId: session.counter.locationId };
  try {
    switch (task) {
      case "category edit": await editCategory(manager, data); break;
      case "variant": await addVariant(manager, data); break;
      case "purchase return": await returnPurchase(manager, data); break;
      case "article": await createArticle(manager, data); break;
      case "article images": await updateArticleImages(manager, data); break;
      case "receive": await receiveStock(manager, data); break;
      case "remnant": await convertRemnant(manager, data); break;
      case "count": await countStock(manager, data); break;
      case "brand": await database.brand.create({ data: { name: field(data, "name") } }); break;
      case "category": {
        const unit = field(data, "unit");
        if (unit !== "PIECE" && unit !== "METER") throw new InventoryError("Select a stock unit.");
        const attributeKeys = [...new Set(field(data, "attributes", 300, true).split(",").map((key) => key.trim()).filter(Boolean))];
        await database.category.create({ data: { name: field(data, "name"), unit, attributeKeys } });
        break;
      }
      case "collection": {
        const year = Number(field(data, "year"));
        if (!Number.isInteger(year) || year < 1900 || year > 2200) throw new InventoryError("Check the collection year.");
        await database.collection.create({ data: { name: field(data, "name"), season: field(data, "season"), year } });
        break;
      }
      case "tender":
        await database.tender.create({ data: { name: field(data, "name") } });
        break;
    }
  } catch (error) {
    if (error instanceof InventoryError) return { ok: false, message: error.message };
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return { ok: false, message: "This SKU, barcode, name or supplier reference already exists." };
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return { ok: false, message: "Stock changed while you were posting. Refresh and retry." };
    }
    console.error("Inventory update failed", error instanceof Error ? error.name : "Unknown error");
    return { ok: false, message: "Unable to save. Check the details and retry." };
  }
  revalidatePath("/inventory");
  revalidatePath("/");
  return { ok: true, message: "Saved." };
}
