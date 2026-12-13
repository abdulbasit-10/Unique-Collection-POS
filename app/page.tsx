import { redirect } from "next/navigation";
import { loadCatalogue } from "../features/checkout/catalogue";
import { Checkout } from "../features/checkout/checkout";
import { localCounter } from "../features/checkout/counter";
import { staffSession } from "../features/access/session";
import { database } from "../prisma/client";
import { CounterLinks } from "../features/presentation/counter-detail";

export const dynamic = "force-dynamic";

export default async function Home() {
  const [counter, session] = await Promise.all([localCounter(), staffSession()]);
  if (!counter) redirect("/sign-in");
  const [{ products, location }, tenders, openShift] = await Promise.all([
    loadCatalogue(counter.locationId),
    database.tender.findMany({
      where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" },
    }),
    database.counterShift.findFirst({ where: { ...counter, closedAt: null }, select: { id: true } }),
  ]);
  return <Checkout
    shiftOpen={Boolean(openShift)}
    inventoryLink={Boolean(session && session.staff.role !== "CASHIER")}
    products={products}
    location={location}
    tenders={tenders}
    cashier={session?.staff.displayName}
    counterName={session?.counter.name}
    counterScope={`${counter.locationId}/${session?.counter.id ?? "dev"}/${counter.cashierId}`}
    controls={session && <CounterLinks role={session.staff.role} />}
  />;
}
