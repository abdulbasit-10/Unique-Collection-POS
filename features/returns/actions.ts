"use server";

import { may } from "../access/permissions";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { database } from "../../prisma/client";
import { Prisma } from "../../prisma/generated/client";
import { staffSession } from "../access/session";
import { InventoryError } from "../inventory/inventory";
import type { ActionState } from "../inventory/actions";
import { postReturn } from "./returns";

async function recordReturn(operation: "return" | "void", data: FormData): Promise<ActionState> {
  const session = await staffSession();
  if (!session) return { ok: false, message: "Sign in before processing a return." };
  let id: string;
  try {
    id = await postReturn({
      actorId: session.staff.id, locationId: session.counter.locationId, mayOverride: may(session.staff.role, "returnOverrides"),
    }, data, operation);
    revalidatePath("/returns");
    revalidatePath("/");
  } catch (error) {
    if (error instanceof InventoryError) return { ok: false, message: error.message };
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2034", "P2002"].includes(error.code)) {
      return { ok: false, message: "This return changed during submission. Reload the receipt before retrying." };
    }
    console.error("Return failed", error instanceof Error ? error.name : "Unknown error");
    return { ok: false, message: "Unable to post the return." };
  }
  const voucher = await database.storeCreditVoucher.findUnique({ where: { returnId: id }, select: { id: true } });
  if (voucher) redirect(`/returns/voucher?return=${encodeURIComponent(id)}`);
  return { ok: true, message: `${operation === "void" ? "Sale voided" : "Return saved"}: ${id}.` };
}

export async function returnSale(_: ActionState, data: FormData): Promise<ActionState> {
  return recordReturn("return", data);
}

export async function voidSale(_: ActionState, data: FormData): Promise<ActionState> {
  return recordReturn("void", data);
}
