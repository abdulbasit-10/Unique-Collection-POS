import { staffSession } from "../../../features/access/session";
import { SaleError } from "../../../features/checkout/sales";
import { prepareOffline, syncOffline } from "../../../features/offline/server";
import { InventoryError } from "../../../features/inventory/inventory";
import { syncOfflineReturn } from "../../../features/offline/offline-returns";
import { database } from "../../../prisma/client";
import { printAgentConfig } from "../../../features/printing/agent-config";
import { cookies } from "next/headers";
import { languageCookie, readLanguage } from "../../../features/presentation/messages";

export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin) return Response.json({ error: "Invalid request origin." }, { status: 403 });
  const session = await staffSession();
  if (!session) return Response.json({ error: "Sign in as the original cashier on this counter." }, { status: 401 });
  const counter = { locationId: session.counter.locationId, counterId: session.counter.id, cashierId: session.staff.id };
  const requestBody: unknown = await request.json().catch(() => null);
  if (!requestBody || typeof requestBody !== "object") return Response.json({ error: "Invalid offline request." }, { status: 400 });
  const body = requestBody as Record<string, unknown>;
  try {
    if (body.operation === "prepare") return Response.json({ ...await prepareOffline(counter), printAgent: printAgentConfig(),
      language: readLanguage((await cookies()).get(languageCookie)?.value),
    }, { headers: { "Cache-Control": "no-store" } });
    if (body.operation === "sync") return Response.json(await syncOffline(counter, body.packet));
    if (body.operation === "return") return Response.json(await syncOfflineReturn(counter, body.packet), { headers: { "Cache-Control": "no-store" } });
    if (body.operation === "check-return-draft") {
      const receiptNumber = body.receipt;
      if (typeof receiptNumber !== "string" || !/^[A-Z0-9-]{1,96}$/.test(receiptNumber)) throw new InventoryError("Enter a valid receipt number.");
      const match = await database.sale.findFirst({ where: { receiptNumber, locationId: counter.locationId }, select: { id: true } });
      return Response.json({ found: Boolean(match) }, { headers: { "Cache-Control": "no-store" } });
    }
    return Response.json({ error: "Unknown offline request." }, { status: 400 });
  } catch (error) {
    if (error instanceof SaleError || error instanceof InventoryError) return Response.json({ error: error.message }, { status: 409 });
    console.error("Offline counter failed", error instanceof Error ? error.name : "Unknown error");
    return Response.json({ error: "The offline request could not be confirmed. Retry when connected." }, { status: 503 });
  }
}
