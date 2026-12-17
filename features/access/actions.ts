"use server";

import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { database } from "../../prisma/client";
import { digest, hashPassword, verifyPassword } from "./password";
import { cookieSettings, deviceCookie, registeredBrowser, renewStaffSession, sessionCookie, staffSession } from "./session";
import { idleDeadline } from "./idle-policy";
import { languageCookie, personalLanguageCookie, readLanguage } from "../presentation/messages";

const sessionLength = 8 * 60 * 60;
const attempts = new Map<string, { count: number; until: number }>();
const unavailableHash = hashPassword(randomBytes(32).toString("hex"));

export async function signIn(_: string, data: FormData) {
  const username = String(data.get("username") ?? "").trim().toLowerCase();
  const password = String(data.get("password") ?? "");
  const store = await cookies();
  const device = store.get(deviceCookie)?.value;
  const invalid = "Sign-in failed. Check your username and password.";
  if (!/^[a-z0-9._-]{1,60}$/.test(username) || !password || password.length > 128) return invalid;

  const counter = await registeredBrowser(device);
  if (!counter && data.get("approveBrowser") !== "yes") {
    return "This browser needs owner approval. Refresh this page and sign in as the owner.";
  }
  const now = Date.now();
  const throttleKey = counter ? `${counter.id}/password` : "browser-approval/password";
  const recent = attempts.get(throttleKey);
  if (recent && recent.until > now && recent.count >= 5) return "Too many sign-in attempts. Try again in 15 minutes.";
  if (!recent || recent.until <= now) attempts.set(throttleKey, { count: 1, until: now + 900_000 });
  else recent.count++;

  const staff = await database.staffAccount.findUnique({ where: { username } });
  if (!verifyPassword(password, staff?.passwordHash ?? unavailableHash) || !staff?.active) return invalid;
  if (!counter && staff.role !== "OWNER") return "Ask the owner to approve this browser first.";

  attempts.delete(throttleKey);
  const token = randomBytes(32).toString("hex");
  const counterToken = counter && device ? device : randomBytes(32).toString("hex");
  const previous = store.get(sessionCookie)?.value;
  const signedIn = await database.$transaction(async (tx) => {
    let counterId = counter?.id;
    if (!counterId) {
      const stores = await tx.location.findMany({ take: 2, select: { id: true } });
      if (stores.length !== 1) return false;

      const locationId = stores[0].id;
      const number = await tx.registeredCounter.count({ where: { locationId } });
      const browser = await tx.registeredCounter.create({ data: {
        name: `Counter ${String(number + 1).padStart(2, "0")}`,
        locationId,
        keyHash: digest(counterToken),
      } });
      counterId = browser.id;
      await tx.auditEntry.create({ data: {
        actorId: staff.id, locationId, action: "COUNTER_APPROVED", subject: browser.id,
        detail: { name: browser.name },
      } });
    }

    if (previous) await tx.staffSession.deleteMany({ where: { id: digest(previous) } });
    await tx.staffSession.create({
      data: { id: digest(token), counterId, staffId: staff.id, expiresAt: idleDeadline() },
    });
    return true;
  });
  if (!signedIn) return "Set up a single store before approving a browser.";
  store.set(sessionCookie, token, { ...cookieSettings, maxAge: sessionLength });
  const language = readLanguage(store.get(personalLanguageCookie(staff.id))?.value ?? store.get(languageCookie)?.value);
  store.set(languageCookie, language, { ...cookieSettings, maxAge: 31_536_000 });
  store.set(personalLanguageCookie(staff.id), language, { ...cookieSettings, maxAge: 31_536_000 });
  store.set(deviceCookie, counterToken, { ...cookieSettings, maxAge: 60 * 60 * 24 * 180 });
  redirect("/");
}

export async function signOut() {
  const store = await cookies();
  const token = store.get(sessionCookie)?.value;
  if (token) await database.staffSession.deleteMany({ where: { id: digest(token) } });
  store.delete(sessionCookie);
  redirect("/sign-in");
}

export async function refreshActiveSession() {
  const store = await cookies();
  return renewStaffSession(store.get(sessionCookie)?.value, store.get(deviceCookie)?.value);
}


/** Switches the signed-in cashier using a personal PIN on the active counter. */
export async function switchCashier(_: string, data: FormData) {
  const current = await staffSession();
  if (!current) return "Sign in with your password on this counter first.";
  const username = String(data.get("username") ?? "").trim().toLowerCase();
  const pin = String(data.get("pin") ?? "");
  if (!/^[a-z0-9._-]{1,60}$/.test(username) || !/^\d{6}$/.test(pin)) return "Enter your username and six-digit PIN.";
  const now = Date.now();
  const key = `${current.counter.id}/pin`;
  const recent = attempts.get(key);
  if (recent && recent.until > now && recent.count >= 5) return "Too many attempts. Retry in 15 minutes.";
  const next = await database.staffAccount.findUnique({ where: { username, active: true } });
  if (!verifyPassword(pin, next?.pinHash ?? unavailableHash) || !next?.pinHash) {
    attempts.set(key, { count: recent && recent.until > now ? recent.count + 1 : 1, until: now + 900_000 });
    return "PIN sign-in failed.";
  }

  const store = await cookies();
  const previous = store.get(sessionCookie)?.value;
  if (!previous) return "This session has ended.";
  const token = randomBytes(32).toString("hex");
  await database.$transaction(async (tx) => {
    await tx.staffSession.delete({ where: { id: digest(previous) } });
    await tx.staffSession.create({ data: {
      id: digest(token), staffId: next.id, counterId: current.counter.id,
      expiresAt: idleDeadline(),
    } });
  });
  attempts.delete(key);
  store.set(sessionCookie, token, { ...cookieSettings, maxAge: sessionLength });
  store.set(languageCookie, readLanguage(store.get(personalLanguageCookie(next.id))?.value), { ...cookieSettings, maxAge: 31_536_000 });
  redirect("/");
}
