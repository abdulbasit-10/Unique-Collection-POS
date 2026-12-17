"use server";

import { revalidatePath } from "next/cache";
import { database } from "../../prisma/client";
import { staffSession } from "../access/session";
import { parseHundredths } from "../checkout/model";
import type { ActionState } from "./actions";

export async function saveWebsiteStockBuffer(_: ActionState, data: FormData): Promise<ActionState> {
  const session = await staffSession();
  if (session?.staff.role !== "OWNER") return { ok: false, message: "Only the owner can change the website stock buffer." };
  const value = data.get("buffer");
  const buffer = typeof value === "string" && value.length < 14 ? parseHundredths(value) : null;
  if (buffer === null || buffer > 999900) return { ok: false, message: "Enter a stock buffer from 0 to 9,999." };
  const locationId = session.counter.locationId;
  await database.$transaction(async (tx) => {
    await tx.location.update({ where: { id: locationId }, data: { websiteStockBufferHundredths: buffer } });
    await tx.auditEntry.create({ data: { locationId, actorId: session.staff.id, action: "WEBSITE_STOCK_BUFFER_SET", subject: locationId, detail: { buffer } } });
  });
  revalidatePath("/inventory/website-stock");
  return { ok: true, message: "Saved." };
}
