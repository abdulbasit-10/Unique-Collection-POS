import Link from "next/link";
import { loadCatalogue } from "../features/checkout/catalogue";
import { Checkout } from "../features/checkout/checkout";
import { localCounter } from "../features/checkout/counter";
import { signOut } from "../features/access/actions";
import { staffSession } from "../features/access/session";
import { database } from "../prisma/client";

export const dynamic = "force-dynamic";

export default async function Home() {
  const [counter, session] = await Promise.all([localCounter(), staffSession()]);
  if (!counter) return <main className="operations"><h1>Unique Collection POS</h1><Link href="/sign-in">Sign in to the counter</Link></main>;
  const [{ products, location }, tenders] = await Promise.all([
    loadCatalogue(counter.locationId),
    database.tender.findMany({
      where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" },
    }),
  ]);
  return <Checkout products={products} location={location} tenders={tenders} cashier={session?.staff.displayName} counterName={session?.counter.name} counterScope={`${counter.locationId}/${session?.counter.id ?? "dev"}/${counter.cashierId}`} controls={session && <>
    <Link href="/shift">Cash shift</Link><Link href="/receipts">Receipts</Link><Link href="/returns">Returns</Link>
    {session.staff.role !== "CASHIER" && <><Link href="/inventory">Inventory</Link><Link href="/reports">Reports</Link></>}
    {session.staff.role === "OWNER" && <Link href="/staff">Staff</Link>}
    <Link href="/switch-cashier">Switch cashier</Link>
    <form action={signOut}><button type="submit">Sign out</button></form>
  </>} />;
}





