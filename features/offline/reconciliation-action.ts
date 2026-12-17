"use server";

import { may } from "../access/permissions";
import { revalidatePath } from "next/cache";
import { Prisma } from "../../prisma/generated/client";
import { staffSession } from "../access/session";
import type { ActionState } from "../inventory/actions";
import { field, InventoryError } from "../inventory/inventory";
import { reconcileStock } from "./reconciliation";

export async function resolveOfflineStock(_: ActionState, data: FormData): Promise<ActionState> {
  const session = await staffSession();
  if (!session || !may(session.staff.role, "inventory")) return { ok: false, message: "A manager or owner must reconcile stock." };
  try {
    await reconcileStock(session.counter.locationId, session.staff.id, field(data, "exception ID"), field(data, "reconciliation note", 300));
  } catch (error) {
    if (error instanceof InventoryError) return { ok: false, message: error.message };
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { ok: false, message: "Stock changed. Reload the exception and retry." };
    throw error;
  }
  revalidatePath("/inventory/reconciliation");
  return { ok: true, message: "Stock exception reconciled." };
}
