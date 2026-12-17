"use server";

import { may } from "../access/permissions";
import { cookies } from "next/headers";
import { cookieSettings, staffSession } from "../access/session";
import { printSize } from "./settings";

export async function savePrintSettings(data: FormData) {
  const session = await staffSession();
  if (!session || !may(session.staff.role, "printTemplates")) return;
  const part = data.get("part");
  const text = (name: string, length: number) => String(data.get(name) ?? "").trim().slice(0, length);
  const setting = part === "receipt" ? {
    width: printSize(data.get("width"), 80), header: text("header", 80) || "Unique Collection",
    policy: text("policy", 240), autoPrint: data.has("autoPrint"),
  } : part === "label" ? {
    width: printSize(data.get("width"), 40), height: printSize(data.get("height"), 30),
    brand: data.has("brand"), design: data.has("design"), category: data.has("category"),
    price: data.has("price"), stacked: data.get("layout") !== "compact",
  } : null;
  if (!setting) return;
  (await cookies()).set(`uc_print_${part}_${session.counter.id}`, JSON.stringify(setting), { ...cookieSettings, maxAge: 31_536_000 });
}
