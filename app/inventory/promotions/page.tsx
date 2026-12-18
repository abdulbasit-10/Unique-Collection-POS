import { redirect } from "next/navigation";
import { database } from "../../../prisma/client";
import { staffSession } from "../../../features/access/session";
import { savePromotion, stopPromotion } from "../../../features/inventory/promotion-actions";
import { InventoryForm } from "../../../features/inventory/form";
import { CounterDetail } from "../../../features/presentation/counter-detail";
import { Text } from "../../../features/presentation/language";

const day = new Intl.DateTimeFormat("en-PK", { dateStyle: "medium", timeZone: "Asia/Karachi" });

export default async function PromotionsPage() {
  const session = await staffSession();
  if (!session) redirect("/sign-in");
  if (session.staff.role !== "OWNER") redirect("/");
  const [categories, brands, collections, articles, promotions] = await Promise.all([
    database.category.findMany({ orderBy: { name: "asc" } }), database.brand.findMany({ orderBy: { name: "asc" } }),
    database.collection.findMany({ orderBy: { name: "asc" } }), database.article.findMany({ select: { id: true, name: true, designNumber: true }, orderBy: { name: "asc" } }),
    database.promotion.findMany({ where: { locationId: session.counter.locationId }, orderBy: { startsAt: "desc" }, take: 100 }),
  ]);
  const seasons = [...new Set(collections.map(({ season }) => season))].map((season) => ({ id: season, name: season }));
  const groups = [["category", "Category", categories], ["brand", "Brand", brands], ["collection", "Collection", collections],
    ["season", "Season", seasons], ["article", "Article", articles.map((row) => ({ ...row, name: `${row.designNumber} · ${row.name}` }))]] as const;
  const names = new Map<string, string>(groups.flatMap(([scope, label, items]) => items.map((item) => [`${scope}:${item.id}`, `${label} · ${item.name}`] as const)));
  return <CounterDetail session={session} section="/inventory" title="Promotions" description="Schedule the best eligible discount on each sale line.">
    <InventoryForm title="Create promotion" submit="Save promotion" action={savePromotion}>
      <label><Text>Name</Text><input name="name" required maxLength={100} /></label>
      <label><Text>Promotion target</Text><select name="target" required><option value=""><Text>Select target</Text></option>
        {groups.map(([scope, label, items]) => <optgroup key={scope} label={label}>{items.map((item) => <option key={item.id} value={`${scope}:${item.id}`}>{item.name}</option>)}</optgroup>)}
      </select></label>
      <label><Text>Discount type</Text><select name="kind"><option value="percent"><Text>Percentage</Text></option><option value="fixed"><Text>PKR amount</Text></option><option value="bogo">Buy X, get Y of the same SKU</option></select></label>
      <label>Discount value or buy quantity<input name="value" type="number" min="0.01" step="0.01" required /></label>
      <label>Free quantity for buy-X-get-Y<input name="free units" type="number" min="1" max="100" step="1" /></label>
      <label><Text>From</Text><input name="start" type="date" required /></label>
      <label><Text>Through</Text><input name="end" type="date" required /></label>
    </InventoryForm>
    <section className="operations-card"><h2><Text>Scheduled promotions</Text></h2>
      <table><thead><tr><th><Text>Name</Text></th><th><Text>Promotion target</Text></th><th><Text>Discount</Text></th><th><Text>From</Text></th><th><Text>Through</Text></th><th><Text>Status</Text></th></tr></thead>
        <tbody>{promotions.map((row) => <tr key={row.id}><td>{row.name}</td><td>{names.get(`${row.scope}:${row.target}`) ?? row.target}</td>
          <td>{row.kind === "bogo" ? `Buy ${row.value}, get ${row.freeUnits}` : `${Number(row.value) / 100}${row.kind === "percent" ? "%" : " PKR"}`}</td><td>{day.format(row.startsAt)}</td><td>{day.format(new Date(+row.endsAt - 1))}</td>
          <td>{!row.active ? <Text>Stopped</Text> : +row.endsAt <= Date.now() ? <Text>Ended</Text> : <form action={stopPromotion}>
            <input type="hidden" name="promotion" value={row.id} /><button type="submit" className="secondary"><Text>Stop promotion</Text></button>
          </form>}</td></tr>)}</tbody></table>
    </section>
  </CounterDetail>;
}
