import { staffSession } from "../../../features/access/session";
import { reminderDraft } from "../../../features/customers/reminders";

export async function GET(request: Request) {
  const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
  const session = await staffSession();
  if (!session) return new Response(null, { status: 303, headers: { ...headers, Location: "/sign-in" } });
  if (session.staff.role === "CASHIER") return new Response(null, { status: 403, headers });
  const customer = new URL(request.url).searchParams.get("customer");
  if (!customer || !/^[0-9a-f-]{36}$/i.test(customer)) return new Response(null, { status: 400, headers });
  const draft = await reminderDraft(session.counter.locationId, customer);
  const destination = draft ?? `/customers?customer=${encodeURIComponent(customer)}&reminder=unavailable`;
  return new Response(null, { status: 303, headers: { ...headers, Location: destination } });
}
