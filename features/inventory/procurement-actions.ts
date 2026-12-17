"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "../../prisma/generated/client";
import { may } from "../access/permissions";
import { staffSession } from "../access/session";
import type { ActionState } from "./actions";
import { InventoryError } from "./inventory";
import { createPurchaseOrder, recordSupplierPayment } from "./procurement";

export async function updateProcurement(operation: "order" | "payment", _: ActionState, data: FormData): Promise<ActionState> {
  const session = await staffSession();
  if (!session || !may(session.staff.role, "inventory") || (operation === "payment" && session.staff.role !== "OWNER")) {
    return { ok: false, message: "Access is required for this procurement action." };
  }
  const manager = { locationId: session.counter.locationId, actorId: session.staff.id };
  try {
    if (operation === "order") await createPurchaseOrder(manager, data);
    else if (operation === "payment") await recordSupplierPayment(manager, data);
    else return { ok: false, message: "Choose a procurement action." };
  } catch (error) {
    if (error instanceof InventoryError) return { ok: false, message: error.message };
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034"].includes(error.code)) {
      return { ok: false, message: "The record already exists or changed. Refresh and retry." };
    }
    throw error;
  }
  revalidatePath("/inventory");
  revalidatePath("/inventory/procurement");
  return { ok: true, message: "Saved." };
}
