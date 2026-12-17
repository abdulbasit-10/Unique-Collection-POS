import { staffSession } from "../../../features/access/session";
import { customerPhoneAliases, customerPhoneKey } from "../../../features/checkout/customer-phone";
import { database } from "../../../prisma/client";

export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin) return Response.json({}, { status: 403 });
  const session = await staffSession();
  if (!session) return Response.json({ error: "Sign in to look up a customer." }, { status: 401 });
  const input = await request.json().catch(() => null);
  const phone = typeof input?.phone === "string" && input.phone.length <= 24 ? customerPhoneKey(input.phone) : null;
  if (!phone) return Response.json({ error: "Enter a valid customer phone." }, { status: 400 });
  const locationId = session.counter.locationId;
  const [profile, match] = await Promise.all([
    database.customer.findUnique({ where: { locationId_phone: { locationId, phone } }, select: { id: true, name: true, creditLimitPaisa: true } }),
    database.sale.findFirst({ where: { locationId, customerPhone: { in: customerPhoneAliases(phone) } }, select: { id: true } }),
  ]);
  const outstanding = profile ? (await database.customerCreditEntry.aggregate({ where: { customerId: profile.id }, _sum: { amountPaisa: true } }))._sum.amountPaisa ?? 0n : 0n;
  return Response.json({ phone, found: Boolean(profile || match), name: profile?.name,
    availableCreditPaisa: profile ? Math.max(0, Number(profile.creditLimitPaisa - outstanding)) : undefined,
  }, { headers: { "Cache-Control": "no-store" } });
}
