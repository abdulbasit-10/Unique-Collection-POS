"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "../../prisma/generated/client";
import { staffSession } from "../access/session";
import { InventoryError } from "../inventory/inventory";
import type { ActionState } from "../inventory/actions";
import { postReturn } from "./returns";

export async function returnSale(_: ActionState, data: FormData): Promise<ActionState> {
  const session = await staffSession();
  if (!session) return { ok: false, message: "Sign in before processing a return." };
  try {
    const id = await postReturn({
      actorId: session.staff.id, locationId: session.counter.locationId, mayOverride: session.staff.role !== "CASHIER",
    }, data);
    revalidatePath("/returns");
    revalidatePath("/");
    return { ok: true, message: `Return saved: ${id}.` };
  } catch (error) {
    if (error instanceof InventoryError) return { ok: false, message: error.message };
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2034", "P2002"].includes(error.code)) {
      return { ok: false, message: "This return changed during submission. Reload the receipt before retrying." };
    }
    console.error("Return failed", error instanceof Error ? error.name : "Unknown error");
    return { ok: false, message: "Unable to post the return." };
  }
}
