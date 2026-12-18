import Link from "next/link";
import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { database } from "../../../prisma/client";
import { staffSession } from "../../../features/access/session";
import { may } from "../../../features/access/permissions";
import { money } from "../../../features/checkout/model";
import { InventoryForm } from "../../../features/inventory/form";
import { changeLayaway } from "../../../features/inventory/layaway-actions";
import { CounterDetail } from "../../../features/presentation/counter-detail";

export default async function LayawayPage() {
  const session = await staffSession();
  if (!session) redirect("/sign-in");
  if (!may(session.staff.role, "inventory")) redirect("/");
  const locationId = session.counter.locationId;
  const [customers, variants, reservations] = await Promise.all([
    database.customer.findMany({ where: { locationId }, orderBy: { name: "asc" }, select: { id: true, name: true, phone: true } }),
    database.variant.findMany({ where: { active: true, article: { category: { unit: "PIECE" } } }, orderBy: { sku: "asc" },
      select: { id: true, sku: true, article: { select: { name: true } } } }),
    database.layaway.findMany({ where: { locationId }, orderBy: { createdAt: "desc" }, take: 100 }),
  ]);
  const names = new Map(customers.map(({ id, name }) => [id, name]));
  return <CounterDetail session={session} section="/inventory" title="Bayana / layaway" description="Take a cash deposit to reserve a piece item at its current regular price.">
    <InventoryForm title="Reserve stock" submit="Save cash deposit" action={changeLayaway.bind(null, "reserve")}>
      <input type="hidden" name="reservation" value={randomUUID()} />
      <label>Customer<select name="customer" required><option value="">Select customer</option>{customers.map((customer) =>
        <option key={customer.id} value={customer.id}>{customer.name} · {customer.phone}</option>)}</select></label>
      <label>Item<select name="item" required><option value="">Select item</option>{variants.map((item) =>
        <option key={item.id} value={item.id}>{item.sku} · {item.article.name}</option>)}</select></label>
      <label>Quantity<input name="quantity" type="number" min="1" max="999" step="1" required /></label>
      <label>Cash deposit (PKR)<input name="deposit" type="number" min="0.01" step="0.01" required /></label>
    </InventoryForm>
    <section className="operations-card"><h2>Reservations</h2>
      {!reservations.length && <p>No reservations yet.</p>}
      {reservations.map((row) => <details key={row.id}><summary>{row.description} × {row.quantity} · {names.get(row.customerId)} · {row.status}</summary>
        <p>Deposit {money(Number(row.depositPaisa))} · Balance {money(Number(row.totalPaisa - row.depositPaisa))}</p>
        {row.saleId && <Link href={`/receipts?receipt=UC-${row.saleId.toUpperCase()}`}>View sale receipt</Link>}
        {row.status === "OPEN" && <div className="operations-grid">
          <InventoryForm title="Collect reservation" submit="Complete cash sale" action={changeLayaway.bind(null, "collect")}>
            <input type="hidden" name="reservation" value={row.id} /><label><input name="confirmed" type="checkbox" required /> Received the remaining cash</label>
          </InventoryForm>
          <InventoryForm title="Cancel reservation" submit="Cancel and record refund" action={changeLayaway.bind(null, "cancel")}>
            <input type="hidden" name="reservation" value={row.id} /><label><input name="confirmed" type="checkbox" required /> Returned the deposit in cash</label>
          </InventoryForm>
        </div>}
      </details>)}
    </section>
  </CounterDetail>;
}
