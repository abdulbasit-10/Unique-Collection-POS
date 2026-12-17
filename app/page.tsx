import { may } from "../features/access/permissions";
import { redirect } from "next/navigation";
import { loadCatalogue } from "../features/checkout/catalogue";
import { Checkout } from "../features/checkout/checkout";
import { localCounter } from "../features/checkout/counter";
import { staffSession } from "../features/access/session";
import { database } from "../prisma/client";
import { CounterLinks } from "../features/presentation/counter-detail";
import { printSettings } from "../features/printing/settings";
import { Text } from "../features/presentation/language";
import { promotionRules } from "../features/inventory/promotion-rules";
import { printAgentConfig } from "../features/printing/agent-config";

export const dynamic = "force-dynamic";

export default async function Home({ searchParams }: { searchParams: Promise<{ exchange?: string; withoutReceipt?: string }> }) {
  const [counter, session] = await Promise.all([localCounter(), staffSession()]);
  if (!counter) redirect("/sign-in");
  const { exchange, withoutReceipt } = await searchParams;
  const [{ products, location }, tenders, openShift, printing, salespeople, promotions] = await Promise.all([
    loadCatalogue(counter.locationId),
    database.tender.findMany({
      where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" },
    }),
    database.counterShift.findFirst({ where: { ...counter, closedAt: null }, select: { id: true } }),
    session ? printSettings(session.counter.id) : null,
    session ? database.staffAccount.findMany({ where: { active: true }, select: { id: true, displayName: true }, orderBy: { displayName: "asc" } }) : [],
    promotionRules(counter.locationId),
  ]);
  const voucher = session && exchange && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(exchange)
    ? await database.storeCreditVoucher.findFirst({
      where: {
        ...(withoutReceipt === "yes" ? { unreceiptedReturnId: exchange } : { returnId: exchange }),
        locationId: counter.locationId, remainingPaisa: { gt: 0n },
        ...(session.staff.role === "CASHIER" && { saleReturn: { actorId: session.staff.id } }),
      },
      select: { code: true, remainingPaisa: true },
    }) : null;
  return <Checkout
    promotions={promotions}
    printAgent={session ? printAgentConfig() : null}
    salespeople={salespeople}
    autoPrint={printing?.receipt.autoPrint}
    exchangeCredit={voucher ? { code: voucher.code, balance: Number(voucher.remainingPaisa) } : undefined}
    shiftOpen={Boolean(openShift)}
    inventoryLink={Boolean(session && may(session.staff.role, "inventory"))}
    products={products}
    location={location}
    tenders={tenders}
    cashier={session?.staff.displayName}
    counterName={session?.counter.name}
    counterScope={`${counter.locationId}/${session?.counter.id ?? "dev"}/${counter.cashierId}`}
    controls={session && <><a href="/offline-counter/index.html"><Text>Offline checkout</Text></a><CounterLinks role={session.staff.role} /></>}
  />;
}
