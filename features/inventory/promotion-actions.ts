"use server";

import { revalidatePath } from "next/cache";
import { staffSession } from "../access/session";
import type { ActionState } from "./actions";
import { InventoryError } from "./inventory";
import { createPromotion } from "./promotion-rules";
import { database } from "../../prisma/client";

export async function stopPromotion(data: FormData) {
  const session = await staffSession();
  const id = data.get("promotion");
  if (session?.staff.role !== "OWNER" || typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) return;
  const locationId = session.counter.locationId;
  await database.$transaction(async (tx) => {
    const updated = await tx.promotion.updateMany({ where: { id, locationId, active: true }, data: { active: false } });
    if (updated.count) await tx.auditEntry.create({ data: { locationId, actorId: session.staff.id, subject: id, action: "PROMOTION_STOPPED", detail: {} } });
  });
  revalidatePath("/inventory/promotions");
  revalidatePath("/");
}

export async function savePromotion(_: ActionState, data: FormData): Promise<ActionState> {
  const session = await staffSession();
  if (session?.staff.role !== "OWNER") return { ok: false, message: "Only the owner can create promotions." };
  try {
    await createPromotion({ locationId: session.counter.locationId, actorId: session.staff.id }, data);
  } catch (error) {
    if (error instanceof InventoryError) return { ok: false, message: error.message };
    throw error;
  }
  revalidatePath("/inventory/promotions");
  revalidatePath("/");
  return { ok: true, message: "Saved." };
}
