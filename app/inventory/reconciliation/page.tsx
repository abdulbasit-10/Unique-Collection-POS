import { Text } from "../../../features/presentation/language";
import { may } from "../../../features/access/permissions";
import Link from "next/link";
import { redirect } from "next/navigation";
import { staffSession } from "../../../features/access/session";
import { InventoryForm } from "../../../features/inventory/form";
import { resolveOfflineStock } from "../../../features/offline/reconciliation-action";
import { stockExceptions } from "../../../features/offline/reconciliation";
import { CounterDetail } from "../../../features/presentation/counter-detail";

export default async function ReconciliationPage() {
  const session = await staffSession();
  if (!session) redirect("/sign-in");
  if (!may(session.staff.role, "inventory")) redirect("/");
  const entries = await stockExceptions(session.counter.locationId);
  return <CounterDetail session={session} section="/inventory" title="Offline stock reconciliation" description="Review negative stock created by offline receipts and record the stock correction.">
    <div className="detail-actions">
      <Link className="secondary" href="/inventory/counts"><Text>Stock counts</Text></Link>
      <Link className="secondary" href="/inventory#receive-stock"><Text>Receive stock</Text></Link>
    </div>
    {!entries.length && <p className="operations-card"><Text>No unresolved offline stock exceptions.</Text></p>}
    {entries.map((entry) => <InventoryForm key={entry.id} title={entry.item} action={resolveOfflineStock} submit="Resolve exception">
      <input type="hidden" name="exception ID" value={entry.id} />
      <Link href={`/receipts?receipt=${encodeURIComponent(entry.receiptNumber)}`}>{entry.receiptNumber}</Link>
      <p><Text>Balance at sync</Text> {entry.balance}. <Text>Current balance</Text> {entry.current}.</p>
      <label><Text>Reconciliation note</Text><input name="reconciliation note" maxLength={300} required /></label>
    </InventoryForm>)}
  </CounterDetail>;
}
