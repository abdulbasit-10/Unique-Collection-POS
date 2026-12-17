"use server";

import { revalidatePath } from "next/cache";
import { database } from "../../prisma/client";
import { staffSession } from "./session";
import type { ActionState } from "../inventory/actions";

export async function revokeCounter(_: ActionState, data: FormData): Promise<ActionState> {
  const session = await staffSession();
  if (session?.staff.role !== "OWNER") return { ok: false, message: "Only the owner may revoke a counter." };
  const id = data.get("counter");
  if (typeof id !== "string" || id === session.counter.id) return { ok: false, message: "Use a different registered counter to revoke this one." };

  const changed = await database.$transaction(async (tx) => {
    const locationId = session.counter.locationId;
    const result = await tx.registeredCounter.updateMany({ where: { id, locationId, active: true }, data: { active: false } });
    if (result.count !== 1) return false;
    await tx.staffSession.deleteMany({ where: { counterId: id } });
    await tx.auditEntry.create({ data: { locationId, actorId: session.staff.id, action: "COUNTER_REVOKED", subject: id, detail: {} } });
    return true;
  });
  revalidatePath("/staff");
  return changed ? { ok: true, message: "Counter revoked and its sessions ended." } : { ok: false, message: "This counter is unavailable." };
}

export async function setStaffAccess(_: ActionState, data: FormData): Promise<ActionState> {
  const session = await staffSession();
  if (session?.staff.role !== "OWNER") return { ok: false, message: "Only the owner may manage staff access." };
  const id = data.get("staff");
  const mode = data.get("access");
  if (typeof id !== "string" || (mode !== "enable" && mode !== "disable")) return { ok: false, message: "Select an account and access status." };
  const active = mode === "enable";
  const changed = await database.$transaction(async (tx) => {
    const result = await tx.staffAccount.updateMany({ where: { id, role: { not: "OWNER" }, active: !active }, data: { active } });
    if (result.count !== 1) return false;
    if (!active) await tx.staffSession.deleteMany({ where: { staffId: id } });
    await tx.auditEntry.create({ data: { locationId: session.counter.locationId, actorId: session.staff.id,
      action: "STAFF_ACCESS_CHANGED", subject: id, detail: { active } } });
    return true;
  });
  revalidatePath("/staff");
  return changed ? { ok: true, message: active ? "Staff account enabled." : "Staff account disabled and its sessions ended." } :
    { ok: false, message: "This account is unavailable or already has that status." };
}
