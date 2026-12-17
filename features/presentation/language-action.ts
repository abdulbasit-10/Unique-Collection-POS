"use server";

import { cookies } from "next/headers";
import { cookieSettings, staffSession } from "../access/session";
import { languageCookie, personalLanguageCookie } from "./messages";

export async function setLanguage(data: FormData) {
  const language = data.get("language");
  if (language !== "en" && language !== "ur") return;
  const [store, session] = await Promise.all([cookies(), staffSession()]);
  const settings = { ...cookieSettings, maxAge: 31_536_000 };
  store.set(languageCookie, language, settings);
  if (session) store.set(personalLanguageCookie(session.staff.id), language, settings);
}
