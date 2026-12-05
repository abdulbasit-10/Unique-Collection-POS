"use server";

import { revalidatePath } from "next/cache";
import { database } from "../../prisma/client";
import { Prisma, type StaffRole } from "../../prisma/generated/client";
import { staffSession } from "./session";
import { hashPassword } from "./password";
import type { ActionState } from "../inventory/actions";

export async function createStaff(_: ActionState, data: FormData): Promise<ActionState> {
  const owner = await staffSession();
  if (owner?.staff.role !== "OWNER") return { ok: false, message: "Only the owner can create staff accounts." };
  const username = String(data.get("username") ?? "").trim().toLowerCase();
  const displayName = String(data.get("display name") ?? "").trim();
  const password = String(data.get("password") ?? "");
  const role = data.get("role");
  const pin = String(data.get("PIN") ?? "");
  if (!/^[a-z0-9._-]{1,60}$/.test(username) || !displayName || displayName.length > 100 ||
      (pin && !/^\d{6}$/.test(pin)) || password.length < 12 || password.length > 128 || (role !== "MANAGER" && role !== "CASHIER")) {
    return { ok: false, message: "Check the username, name and role. Passwords require 12–128 characters." };
  }
  try {
    await database.$transaction(async (tx) => {
      const staff = await tx.staffAccount.create({
        data: { username, displayName, passwordHash: hashPassword(password), pinHash: pin ? hashPassword(pin) : null, role: role as StaffRole },
      });
      await tx.auditEntry.create({ data: {
        actorId: owner.staff.id, locationId: owner.counter.locationId, action: "STAFF_CREATED", subject: staff.id, detail: { role },
      } });
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { ok: false, message: "That username already exists." };
    throw error;
  }
  revalidatePath("/staff");
  return { ok: true, message: "Staff account created." };
}

