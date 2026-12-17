"use server";

import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { cookieSettings, staffSession } from "../access/session";
import { customerPhoneKey } from "../checkout/customer-phone";
import type { ActionState } from "../inventory/actions";
import { InventoryError } from "../inventory/inventory";
import { saveCustomer } from "./customers";
import { collectCreditPayment, CreditError, setCreditLimit } from "./credit";
import { revalidatePath } from "next/cache";
import { saveReminderTemplate } from "./reminders";

export async function updateReminderTemplate(_: ActionState, data: FormData): Promise<ActionState> {
  const session = await staffSession();
  if (session?.staff.role !== "OWNER") return { ok: false, message: "Only the owner can edit the reminder template." };
  const value = data.get("template");
  const valid = typeof value === "string" && await saveReminderTemplate(session.counter.locationId, session.staff.id, value.trim());
  if (!valid) return { ok: false, message: "Use up to 400 characters and include {balance}. Only {customer}, {store} and {balance} are supported." };
  revalidatePath("/customers");
  return { ok: true, message: "Reminder template saved." };
}

export async function changeCustomerCredit(operation: "limit" | "payment", _: ActionState, data: FormData): Promise<ActionState> {
  const session = await staffSession();
  if (!session || session.staff.role === "CASHIER") return { ok: false, message: "Managing udhaar requires a manager or owner." };
  if (operation !== "limit" && operation !== "payment") return { ok: false, message: "Choose an udhaar action." };
  const operator = { locationId: session.counter.locationId, actorId: session.staff.id };
  try {
    if (operation === "limit") await setCreditLimit(operator, data);
    else await collectCreditPayment(operator, data);
  } catch (error) {
    if (error instanceof CreditError || error instanceof InventoryError) return { ok: false, message: error.message };
    throw error;
  }
  redirect(`/customers?customer=${encodeURIComponent(String(data.get("customer")))}`);
}

export async function findCustomer(_: ActionState, data: FormData): Promise<ActionState> {
  const session = await staffSession();
  if (!session || session.staff.role === "CASHIER") return { ok: false, message: "Customer profiles require a manager or owner." };
  const input = data.get("phone");
  const phone = typeof input === "string" && input.length <= 24 ? customerPhoneKey(input) : null;
  if (!phone) return { ok: false, message: "Enter a valid customer phone." };
  (await cookies()).set(`uc_customer_lookup_${session.staff.id}_${session.counter.id}`, phone, { ...cookieSettings, path: "/customers", maxAge: 300 });
  redirect("/customers?lookup=1");
}

export async function updateCustomer(_: ActionState, data: FormData): Promise<ActionState> {
  const session = await staffSession();
  if (!session || session.staff.role === "CASHIER") return { ok: false, message: "Customer profiles require a manager or owner." };
  let id: string;
  try {
    id = (await saveCustomer(session.counter.locationId, session.staff.id, data)).id;
  } catch (error) {
    if (error instanceof InventoryError) return { ok: false, message: error.message };
    throw error;
  }
  redirect(`/customers?customer=${encodeURIComponent(id)}`);
}
