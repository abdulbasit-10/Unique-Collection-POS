import { localCounter } from "../../../features/checkout/counter";
import { readSale, SaleError, saveSale } from "../../../features/checkout/sales";

export async function POST(request: Request) {
  const url = new URL(request.url);
  const origin = request.headers.get("origin");
  if (origin !== url.origin || (process.env.NODE_ENV === "development" && !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))) {
    return Response.json({ error: "Request origin is unavailable." }, { status: 403 });
  }

  try {
    const counter = await localCounter();
    if (!counter) return Response.json({ error: "Configure the local cashier first." }, { status: 403 });
    const payload = await request.json().catch(() => null);
    return Response.json(await saveSale(readSale(payload), counter));
  } catch (error) {
    if (error instanceof SaleError) return Response.json({ error: error.message }, { status: 409 });
    console.error("Checkout sale persistence failed", error instanceof Error ? error.name : "Unknown error");
    return Response.json({ error: "Sale could not be confirmed. Retry this payment." }, { status: 503 });
  }
}


