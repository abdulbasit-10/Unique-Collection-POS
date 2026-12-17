import { redirect } from "next/navigation";
import { staffSession } from "../../../features/access/session";
import { CounterDetail } from "../../../features/presentation/counter-detail";
import { Text } from "../../../features/presentation/language";
import { InventoryForm } from "../../../features/inventory/form";
import { websiteStockPreview } from "../../../features/inventory/website-stock";
import { saveWebsiteStockBuffer } from "../../../features/inventory/website-stock-actions";
import { ReportTable } from "../../../features/reports/report-table";

export default async function WebsiteStockPage() {
  const session = await staffSession();
  if (!session) redirect("/sign-in");
  if (session.staff.role !== "OWNER") redirect("/");
  const settings = await websiteStockPreview(session.counter.locationId);
  return <CounterDetail session={session} section="/inventory" title="Website stock buffer" description="Preview stock available for the website after holding back a quantity per variant.">
    <p><Text>Website stock sync is deferred. These quantities are a local preview.</Text></p>
    <InventoryForm title="Website stock buffer" submit="Save stock buffer" action={saveWebsiteStockBuffer}>
      <label><Text>Reserved quantity per variant</Text><input name="buffer" type="number" min="0" max="9999" step="0.01" defaultValue={settings.websiteStockBufferHundredths / 100} required /></label>
    </InventoryForm>
    <ReportTable title="Website stock preview" fields={["SKU", "Article", "Unit", "Stock on hand", "After stock buffer"]}
      rows={settings.rows.map((row) => [row.sku, row.article, row.unit === "METER" ? "m" : "pcs", row.quantity / 100, row.sellable / 100])} />
  </CounterDetail>;
}
