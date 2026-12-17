import { Text } from "../../../features/presentation/language";
import { may } from "../../../features/access/permissions";
import Link from "next/link";
import { redirect } from "next/navigation";
import { database } from "../../../prisma/client";
import { staffSession } from "../../../features/access/session";
import { InventoryForm } from "../../../features/inventory/form";
import { saveCount } from "../../../features/inventory/stock-count-actions";
import { StockCountForm } from "../../../features/inventory/stock-count-form";
import { countSheet } from "../../../features/inventory/stock-counts";
import { CounterDetail } from "../../../features/presentation/counter-detail";

export default async function StockCountsPage({ searchParams }: { searchParams: Promise<{ brand?: string }> }) {
  const session = await staffSession();
  if (!session) redirect("/sign-in");
  if (!may(session.staff.role, "inventory")) redirect("/");
  const { brand } = await searchParams;
  const locationId = session.counter.locationId;
  const [brands, counts] = await Promise.all([
    database.brand.findMany({ orderBy: { name: "asc" } }),
    database.stockCount.findMany({ where: { locationId }, include: { lines: true }, orderBy: { createdAt: "desc" }, take: 25 }),
  ]);
  const selected = brands.find((item) => item.id === brand)?.id ?? "";
  const items = await countSheet(locationId, selected || null);

  return <CounterDetail session={session} section="/inventory" title="Stock counts" description="Count stock by store, brand or selected items, then review variances before posting.">
    <div className="detail-actions"><Link className="secondary" href="/inventory"><Text>Back to inventory</Text></Link></div>
    <section className="operations-card"><h2><Text>Filter the count sheet</Text></h2>
      <form className="operations-form">
        <label><Text>Brand</Text><select name="brand" defaultValue={selected}><option value=""><Text>All brands</Text></option>{brands.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <button className="secondary"><Text>Apply brand</Text></button>
      </form>
    </section>
    {items.length ? <StockCountForm key={selected} items={items} brand={selected} /> : <p className="operations-card"><Text>No sellable items available to count.</Text></p>}
    <h2><Text>Recent count reviews</Text></h2>
    {!counts.length && <p><Text>No count reviews yet.</Text></p>}
    {counts.map((count) => <section key={count.id} className="operations-card">
      <div className="detail-actions"><h3>{count.name}</h3><span>{count.postedAt ? "Posted" : "Awaiting approval"} · {count.scope}</span></div>
      <table><thead><tr><th><Text>Item</Text></th><th><Text>Expected</Text></th><th><Text>Counted</Text></th><th><Text>Variance</Text></th></tr></thead>
        <tbody>{count.lines.map((line) => <tr key={line.id}><td>{line.description}</td><td>{line.expected.toFixed(2)}</td><td>{line.counted.toFixed(2)}</td><td>{line.counted.sub(line.expected).toFixed(2)}</td></tr>)}</tbody>
      </table>
      {!count.postedAt && session.staff.role === "OWNER" && <InventoryForm action={saveCount.bind(null, "post")} title="Approval" submit="Approve and post count">
        <input type="hidden" name="count ID" value={count.id} />
      </InventoryForm>}
    </section>)}
  </CounterDetail>;
}
