import { cookies } from "next/headers";
import { database } from "../../prisma/client";
import { digest } from "./password";
import { idleDeadline } from "./idle-policy";

const cookieNamespace = process.env.POS_CLIENT_TEST === "1" ? "uc_pos_client_test" : "uc_pos";
export const sessionCookie = `${cookieNamespace}_session`;
export const deviceCookie = `${cookieNamespace}_counter`;
export const cookieSettings = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "strict",
  path: "/",
} as const;

/** Resolves this browser's counter without exposing its credential. */
export async function registeredBrowser(token: string | undefined) {
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  return database.registeredCounter.findUnique({
    where: { keyHash: digest(token), active: true },
    select: { id: true },
  });
}

/** Reads the active staff identity and registered counter from a revocable session. */
export async function staffSession() {
  const store = await cookies();
  const token = store.get(sessionCookie)?.value;
  const device = store.get(deviceCookie)?.value;
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  if (!device || !/^[a-f0-9]{64}$/.test(device)) return null;
  const session = await database.staffSession.findUnique({
    where: { id: digest(token), expiresAt: { gt: new Date() }, counter: { keyHash: digest(device), active: true } },
    select: {
      staff: { select: { id: true, displayName: true, role: true, active: true } },
      counter: { select: { id: true, name: true, locationId: true, active: true } },
    },
  });
  if (!session?.staff.active || !session.counter.active) return null;
  return session;
}

/** Only activity from the current, still authorized counter can renew its idle deadline. */
export async function renewStaffSession(token: string | undefined, device: string | undefined, now = Date.now()) {
  if (!token || !device || !/^[a-f0-9]{64}$/.test(token) || !/^[a-f0-9]{64}$/.test(device)) return null;
  const deadline = idleDeadline(now);
  const touched = await database.staffSession.updateMany({
    where: { id: digest(token), expiresAt: { gt: new Date(now) }, staff: { active: true }, counter: { active: true, keyHash: digest(device) } },
    data: { expiresAt: deadline },
  });
  return touched.count === 1 ? deadline.getTime() : null;
}
