"use server";

import { may } from "../access/permissions";
import { revalidatePath } from "next/cache";
import { Prisma } from "../../prisma/generated/client";
import { staffSession } from "../access/session";
import type { ActionState } from "./actions";
import { field, InventoryError } from "./inventory";
import { postCount, submitCount } from "./stock-counts";

export async function saveCount(operation: "submit" | "post", _: ActionState, data: FormData): Promise<ActionState> {
  const session = await staffSession();
  if (!session || !may(session.staff.role, "inventory")) return { ok: false, message: "Inventory requires a manager or owner." };
  if (operation !== "submit" && operation !== "post") return { ok: false, message: "Unknown stock-count action." };
  if (operation === "post" && session.staff.role !== "OWNER") return { ok: false, message: "Only the owner can post stock counts." };
  const manager = { actorId: session.staff.id, locationId: session.counter.locationId };
  try {
    if (operation === "submit") await submitCount(manager, data);
    else await postCount(manager, field(data, "count ID"));
  } catch (error) {
    if (error instanceof InventoryError) return { ok: false, message: error.message };
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return { ok: false, message: "Inventory changed while saving. Refresh and try again." };
    }
    throw error;
  }
  revalidatePath("/inventory/counts");
  revalidatePath("/inventory");
  revalidatePath("/");
  return { ok: true, message: operation === "submit" ? "Count submitted for review." : "Count posted to the stock ledger." };
}
