import Link from "next/link";
import { redirect } from "next/navigation";
import { randomUUID } from "node:crypto";
import { database } from "../../../prisma/client";
import { may } from "../../../features/access/permissions";
import { staffSession } from "../../../features/access/session";
import { InventoryForm } from "../../../features/inventory/form";
import { updateProcurement } from "../../../features/inventory/procurement-actions";
import { purchaseOrders, supplierLedger } from "../../../features/inventory/procurement";
import { CounterDetail } from "../../../features/presentation/counter-detail";
import { Text } from "../../../features/presentation/language";
import { ReportTable } from "../../../features/reports/report-table";

const amount = (value: bigint) => {
  const absolute = value < 0n ? -value : value;
  return `${value < 0n ? "-" : ""}${absolute / 100n}.${String(absolute % 100n).padStart(2, "0")}`;
};
const date = new Intl.DateTimeFormat("en-PK", { dateStyle: "medium", timeZone: "Asia/Karachi" });

export default async function ProcurementPage({ searchParams }: { searchParams: Promise<{ supplier?: string }> }) {
  const session = await staffSession();
  if (!session) redirect("/sign-in");
  if (!may(session.staff.role, "inventory")) redirect("/");
  const locationId = session.counter.locationId;
  const { supplier } = await searchParams;
  const owner = session.staff.role === "OWNER";
  const [orders, suppliers] = await Promise.all([
    purchaseOrders(locationId), owner ? database.supplier.findMany({ where: { purchases: { some: { locationId } } }, orderBy: { name: "asc" } }) : [],
  ]);
  const selected = suppliers.find(({ id }) => id === supplier);
  const ledger = selected ? await supplierLedger(locationId, selected.id) : null;
  return <CounterDetail session={session} section="/inventory" title="Purchase orders and suppliers" description="Order stock, check deliveries and review supplier balances.">
    <InventoryForm title="Create purchase order" submit="Save purchase order" action={updateProcurement.bind(null, "order")}>
      <label><Text>Supplier</Text><input name="supplier" required maxLength={100} /></label>
      <label><Text>Reference</Text><input name="reference" required maxLength={100} /></label>
      <label><Text>One SKU and quantity per line, separated by |</Text><textarea name="lines" rows={5} placeholder="SKU-001 | 4" required maxLength={8000} /></label>
    </InventoryForm>
    <section className="operations-card"><h2><Text>Purchase orders</Text></h2>
      {orders.map((order) => <details key={order.id}><summary>{order.reference} · {order.supplier} · <Text>{order.complete ? "Received in full" : "Awaiting stock"}</Text></summary>
        <ul>{order.lines.map((line) => <li key={line.variantId}>{line.sku} · {line.remaining.toFixed()} / {line.quantity.toFixed()} <Text>remaining</Text></li>)}</ul>
        {!order.complete && <Link className="secondary" href={`/inventory?order=${encodeURIComponent(order.id)}#receive-stock`}><Text>Receive against order</Text></Link>}
      </details>)}
    </section>
    {owner && <section className="operations-card"><h2><Text>Supplier ledger</Text></h2><form className="operations-form">
      <label><Text>Supplier</Text><select name="supplier" required defaultValue={selected?.id ?? ""}><option value=""><Text>Select supplier</Text></option>
        {suppliers.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</select></label>
      <button className="secondary"><Text>View supplier ledger</Text></button>
    </form></section>}
    {selected && ledger && <>
      <p>{selected.name} · <Text>Balance owed</Text> {amount(ledger.balance)} PKR</p>
      {ledger.balance > 0n && <InventoryForm title="Record supplier payment" submit="Save supplier payment" action={updateProcurement.bind(null, "payment")}>
        <input type="hidden" name="supplier" value={selected.id} /><input type="hidden" name="payment ID" value={randomUUID()} />
        <label><Text>Amount (PKR)</Text><input name="amount" type="number" min="0.01" step="0.01" required /></label>
        <label><Text>Reference</Text><input name="reference" required maxLength={100} /></label>
      </InventoryForm>}
      <ReportTable title="Supplier transactions" fields={["Recorded", "Type", "Reference", "Amount (PKR)"]}
        rows={ledger.entries.map((row) => [date.format(row.date), row.kind, row.reference, amount(row.amount)])} />
    </>}
  </CounterDetail>;
}
