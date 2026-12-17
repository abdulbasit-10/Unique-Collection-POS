import { cookies } from "next/headers";
import { deviceCookie, sessionCookie, staffSession } from "../access/session";
import { database } from "../../prisma/client";

/** Resolves a trusted cashier only for the single-machine development counter. */
export async function localCounter() {
  const session = await staffSession();
  if (session) return { cashierId: session.staff.id, locationId: session.counter.locationId };
  const cashierId = process.env.POS_LOCAL_CASHIER_ID?.trim();
  if (process.env.NODE_ENV !== "development" || !cashierId) return null;
  const store = await cookies();
  if (store.has(deviceCookie) || store.has(sessionCookie)) return null;
  const locations = await database.location.findMany({ take: 2, select: { id: true } });
  if (locations.length !== 1) return null;
  return { cashierId, locationId: locations[0].id };
}

