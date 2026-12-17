import { Text } from "../../features/presentation/language";
import { may } from "../../features/access/permissions";
import Link from "next/link";
import { CounterDetail } from "../../features/presentation/counter-detail";
import { redirect } from "next/navigation";
import { staffSession } from "../../features/access/session";
import { reportData } from "../../features/reports/reports";
import { CsvButton } from "../../features/reports/csv-button";
import { PrintButton } from "../../features/printing/print";

function day(value: string | undefined, fallback: string) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return fallback;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value ? value : fallback;
}
const amount = (paisa: bigint) => {
  const value = paisa < 0n ? -paisa : paisa;
  return `${paisa < 0n ? "-" : ""}${value / 100n}.${String(value % 100n).padStart(2, "0")}`;
};
function ReportTable({ title, fields, rows }: { title: string; fields: string[]; rows: (string | number)[][] }) {
  return <section className="operations-card"><h2><Text>{title}</Text></h2><CsvButton filename={`${title}.csv`} headings={fields} rows={rows} />
    <table><thead><tr>{fields.map((heading) => <th key={heading}><Text>{heading}</Text></th>)}</tr></thead>
      <tbody>{rows.map((row, index) => <tr key={index}>{row.map((value, column) => <td key={column}>{value}</td>)}</tr>)}</tbody>
    </table>{!rows.length && <p><Text>No records for this selection.</Text></p>}
  </section>;
}

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ start?: string; end?: string; group?: string; stockBrand?: string; stockCategory?: string; stockCollection?: string; low?: string }> }) {
  const session = await staffSession();
  if (!session) redirect("/sign-in");
  if (!may(session.staff.role, "reports")) redirect("/");
  const today = new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10);
  const params = await searchParams;
  const start = day(params.start, today);
  const end = day(params.end, today);
  const startAt = new Date(`${start}T00:00:00+05:00`);
  const endAt = new Date(new Date(`${end}T00:00:00+05:00`).getTime() + 86_400_000);
  const group = params.group === "brand" || params.group === "category" ? params.group : "article";
  const valid = end >= start && endAt.getTime() - startAt.getTime() <= 366 * 86_400_000;
  const report = valid ? await reportData(session.counter.locationId, startAt, endAt, group) : null;
  const owner = session.staff.role === "OWNER";
  const choices = (key: "brand" | "category" | "collection") =>
    [...new Set(report?.balances.map((row) => row[key]).filter(Boolean) ?? [])].sort();
  const stockRows = report?.balances.filter((row) =>
    (!params.stockBrand || row.brand === params.stockBrand) &&
    (!params.stockCategory || row.category === params.stockCategory) &&
    (!params.stockCollection || row.collection === params.stockCollection) &&
    (params.low !== "yes" || row.low)) ?? [];
  return <CounterDetail session={session} section="/reports" description="Review sales, tender totals and stock for the selected period.">
    <div className="no-print operations-card detail-filter">
      {owner && <Link className="secondary" href="/reports/fiscal"><Text>Fiscal queue</Text></Link>}
      <form className="operations-form">
        <label><Text>From</Text><input type="date" name="start" defaultValue={start} required /></label>
        <label><Text>Through</Text><input type="date" name="end" defaultValue={end} required /></label>
        <label><Text>Group sales by</Text><select name="group" defaultValue={group}><option value="article"><Text>Article</Text></option><option value="brand"><Text>Brand</Text></option><option value="category"><Text>Category</Text></option></select></label>
        <button className="secondary"><Text>Run reports</Text></button>
      </form><PrintButton />
    </div>
    {!report ? <p><Text>Choose a valid date range of up to 366 days.</Text></p> : <>
      <p>{start} to {end} · PKR</p>
      <ReportTable title="Sales and returns" fields={["Group", "Net quantity", "Sales", "Discounts", "Refunds", ...(owner ? ["Gross profit"] : [])]}
        rows={report.sales.map((row) => [row.group, row.quantity / 100, amount(row.revenue), amount(row.discount), amount(row.refund), ...(owner ? [amount(row.revenue - row.refund - row.cost)] : [])])} />
      <ReportTable title="Tender summary" fields={["Tender", "Applied to sales", "Refunded", "Net"]}
        rows={report.tenders.map(([name, row]) => [name, amount(row.paid), amount(row.refund), amount(row.paid - row.refund)])} />
      <ReportTable title="Sales by salesperson" fields={["Salesperson", "Receipts", "Collected before refunds"]}
        rows={report.salespeople.map((row) => [row.name, row.receipts, amount(row.collectedPaisa)])} />
      <p><Text>Closed shift cash variance</Text> {amount(report.cashVariance)}</p>
      <section className="operations-card no-print"><h2><Text>Stock filters</Text></h2>
        <form className="operations-form" action="#stock-report">
          <input type="hidden" name="start" value={start} /><input type="hidden" name="end" value={end} /><input type="hidden" name="group" value={group} />
          <label><Text>Brand</Text><select name="stockBrand" defaultValue={params.stockBrand ?? ""}><option value=""><Text>All brands</Text></option>{choices("brand").map((value) => <option key={value}>{value}</option>)}</select></label>
          <label><Text>Category</Text><select name="stockCategory" defaultValue={params.stockCategory ?? ""}><option value=""><Text>All categories</Text></option>{choices("category").map((value) => <option key={value}>{value}</option>)}</select></label>
          <label><Text>Collection</Text><select name="stockCollection" defaultValue={params.stockCollection ?? ""}><option value=""><Text>All collections</Text></option>{choices("collection").map((value) => <option key={value}>{value}</option>)}</select></label>
          <label><span><input type="checkbox" name="low" value="yes" defaultChecked={params.low === "yes"} /> <Text>Low stock only</Text></span></label>
          <button className="secondary"><Text>Apply stock filters</Text></button>
        </form>
      </section>
      <div id="stock-report">
      <ReportTable title="Stock on hand" fields={["SKU", "Article", "Brand", "Collection", "Category", "Quantity", "Reorder status", "Retail value", ...(owner ? ["Cost value"] : [])]}
        rows={stockRows.map((row) => [row.sku, row.article, row.brand, row.collection, row.category, `${row.quantity / 100} ${row.unit === "METER" ? "m" : "pcs"}`, row.low ? "Low" : "In stock", amount(row.retail), ...(owner ? [amount(row.cost)] : [])])} />
      </div>
    </>}
  </CounterDetail>;
}
