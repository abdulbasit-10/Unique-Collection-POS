import { redirect } from "next/navigation";
import { may } from "../../../features/access/permissions";
import { staffSession } from "../../../features/access/session";
import { CounterDetail } from "../../../features/presentation/counter-detail";
import { Text } from "../../../features/presentation/language";
import { PrintButton } from "../../../features/printing/print";
import { inventoryPerformance, outstandingCreditReport } from "../../../features/reports/phase-two";
import { ReportTable } from "../../../features/reports/report-table";

const date = new Intl.DateTimeFormat("en-PK", { dateStyle: "medium", timeZone: "Asia/Karachi" });
const pkr = (value: bigint) => `${value / 100n}.${String(value % 100n).padStart(2, "0")}`;

export default async function PerformancePage() {
  const session = await staffSession();
  if (!session) redirect("/sign-in");
  if (!may(session.staff.role, "reports")) redirect("/");
  const locationId = session.counter.locationId;
  const [stock, credit] = await Promise.all([inventoryPerformance(locationId), outstandingCreditReport(locationId)]);
  return <CounterDetail session={session} section="/reports" title="Stock and credit reports" description="Review stock age, sell-through and outstanding udhaar.">
    <PrintButton />
    <ReportTable title="Outstanding customer credit" fields={["Name", "Outstanding balance", "Oldest unpaid sale", "Outstanding receipts"]}
      rows={credit.map((row) => [row.name, pkr(row.balance), date.format(row.oldest), row.receipts])} />
    <p><Text>Sell-through uses net units sold divided by net units sold plus current sellable stock.</Text></p>
    <ReportTable title="Collection and season sell-through" fields={["Collection", "Season", "Year", "Unit", "Net quantity sold", "Stock on hand", "Sell-through %"]}
      rows={stock.collections.map((row) => [row.collection, row.season, row.year ?? "—", row.unit === "METER" ? "m" : "pcs", row.sold / 100,
        row.balance / 100, row.sellThrough === null ? "—" : row.sellThrough.toFixed(1)])} />
    <p><Text>Stock age uses first-in, first-out estimates from the sellable stock ledger.</Text></p>
    <ReportTable title="Aged sellable stock" fields={["SKU", "Item", "Unit", "60–89 days", "90–179 days", "180+ days"]}
      rows={stock.aging.map((row) => [row.sku, row.item, row.unit === "METER" ? "m" : "pcs", ...row.buckets.map((value) => value / 100)])} />
  </CounterDetail>;
}
