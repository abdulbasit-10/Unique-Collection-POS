"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { Prisma } from "../../prisma/generated/client";
import { staffSession } from "../access/session";
import { may } from "../access/permissions";
import type { ActionState } from "./actions";
import { InventoryError } from "./inventory";
import { closeLayaway, reserveLayaway } from "./layaway";

export async function changeLayaway(mode: "reserve" | "collect" | "cancel", _: ActionState, data: FormData): Promise<ActionState> {
  const session = await staffSession();
  if (!session || !may(session.staff.role, "inventory")) return { ok: false, message: "Layaway requires inventory access." };
  const manager = { locationId: session.counter.locationId, actorId: session.staff.id };
  let saleId: string | null = null;
  try {
    if (mode === "reserve") await reserveLayaway(manager, data);
    else if (mode === "collect" || mode === "cancel") {
      if (data.get("confirmed") !== "on") return { ok: false, message: "Confirm the cash amount first." };
      saleId = await closeLayaway(manager, String(data.get("reservation") ?? ""), mode);
    } else return { ok: false, message: "Choose a valid layaway action." };
  } catch (error) {
    if (error instanceof InventoryError) return { ok: false, message: error.message };
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034"].includes(error.code)) {
      return { ok: false, message: "The reservation changed. Refresh and retry." };
    }
    throw error;
  }
  revalidatePath("/inventory/layaway");
  revalidatePath("/shift");
  revalidatePath("/");
  if (saleId) redirect(`/receipts?receipt=UC-${saleId.toUpperCase()}&completed=1`);
  return { ok: true, message: "Saved." };
}
