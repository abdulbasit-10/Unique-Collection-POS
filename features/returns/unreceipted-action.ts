"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { Prisma } from "../../prisma/generated/client";
import { staffSession } from "../access/session";
import type { ActionState } from "../inventory/actions";
import { InventoryError } from "../inventory/inventory";
import { postUnreceiptedReturn } from "./unreceipted";

export async function approveUnreceiptedReturn(_: ActionState, data: FormData): Promise<ActionState> {
  const session = await staffSession();
  if (!session) return { ok: false, message: "Sign in before approving a return." };
  let id: string;
  try {
    id = await postUnreceiptedReturn({ locationId: session.counter.locationId, actorId: session.staff.id, role: session.staff.role }, data);
  } catch (error) {
    if (error instanceof InventoryError) return { ok: false, message: error.message };
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034"].includes(error.code)) {
      return { ok: false, message: "This return changed during approval. Retry the submission." };
    }
    throw error;
  }
  revalidatePath("/");
  revalidatePath("/inventory");
  redirect(`/returns/voucher?unreceipted=${encodeURIComponent(id)}`);
}
