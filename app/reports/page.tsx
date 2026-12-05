import Link from "next/link";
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
  return <section className="operations-card"><h2>{title}</h2><CsvButton filename={`${title}.csv`} headings={fields} rows={rows} />
    <table><thead><tr>{fields.map((heading) => <th key={heading}>{heading}</th>)}</tr></thead>
      <tbody>{rows.map((row, index) => <tr key={index}>{row.map((value, column) => <td key={column}>{value}</td>)}</tr>)}</tbody>
    </table>{!rows.length && <p>No records for this selection.</p>}
  </section>;
}

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ start?: string; end?: string; group?: string }> }) {
  const session = await staffSession();
  if (!session) redirect("/sign-in");
  if (session.staff.role === "CASHIER") redirect("/");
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
  return <main className="operations">
    <div className="no-print"><Link href="/">Back to checkout</Link><h1>Reports</h1>
      <form className="operations-form">
        <label>From<input type="date" name="start" defaultValue={start} required /></label>
        <label>Through<input type="date" name="end" defaultValue={end} required /></label>
        <label>Group sales by<select name="group" defaultValue={group}><option value="article">Article</option><option value="brand">Brand</option><option value="category">Category</option></select></label>
        <button className="secondary">Run reports</button>
      </form><PrintButton />
    </div>
    {!report ? <p>Choose a valid date range of up to 366 days.</p> : <>
      <p>{start} to {end} · PKR</p>
      <ReportTable title="Sales and returns" fields={["Group", "Net quantity", "Sales", "Discounts", "Refunds", ...(owner ? ["Gross profit"] : [])]}
        rows={report.sales.map((row) => [row.group, row.quantity / 100, amount(row.revenue), amount(row.discount), amount(row.refund), ...(owner ? [amount(row.revenue - row.refund - row.cost)] : [])])} />
      <ReportTable title="Tender summary" fields={["Tender", "Collected", "Refunded", "Net"]}
        rows={report.tenders.map(([name, row]) => [name, amount(row.paid), amount(row.refund), amount(row.paid - row.refund)])} />
      <p>Closed shift cash variance {amount(report.cashVariance)}</p>
      <ReportTable title="Stock on hand" fields={["SKU", "Article", "Brand", "Collection", "Category", "Quantity", "Reorder status", "Retail value", ...(owner ? ["Cost value"] : [])]}
        rows={report.balances.map((row) => [row.sku, row.article, row.brand, row.collection, row.category, row.quantity / 100, row.low ? "Low" : "In stock", amount(row.retail), ...(owner ? [amount(row.cost)] : [])])} />
    </>}
  </main>;
}

