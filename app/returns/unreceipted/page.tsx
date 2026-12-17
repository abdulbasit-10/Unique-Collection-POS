import { Text } from "../../../features/presentation/language";
import { may } from "../../../features/access/permissions";
import { randomUUID } from "node:crypto";
import Link from "next/link";
import { redirect } from "next/navigation";
import { staffSession } from "../../../features/access/session";
import { loadCatalogue } from "../../../features/checkout/catalogue";
import { InventoryForm } from "../../../features/inventory/form";
import { CounterDetail } from "../../../features/presentation/counter-detail";
import { approveUnreceiptedReturn } from "../../../features/returns/unreceipted-action";

export default async function UnreceiptedReturnPage() {
  const session = await staffSession();
  if (!session) redirect("/sign-in");
  if (!may(session.staff.role, "returnOverrides")) redirect("/returns");
  const { products } = await loadCatalogue(session.counter.locationId);
  return <CounterDetail session={session} section="/returns" title="Return without receipt" description="Approve the received item and issue a store-credit voucher.">
    <Link href="/returns"><Text>Back to returns</Text></Link>
    <InventoryForm action={approveUnreceiptedReturn} title="Manager approval" submit="Approve and issue store credit">
      <input type="hidden" name="return ID" value={randomUUID()} />
      <label><Text>Item</Text><select name="item" required><option value=""><Text>Select item or fabric roll</Text></option>{products.map((product) => <option key={product.sku} value={`${product.variantId}/${product.rollId ?? ""}`}>{product.name} · {product.sku}</option>)}</select></label>
      <label><Text>Quantity (pieces or meters)</Text><input name="quantity" inputMode="decimal" required /></label>
      <label><Text>Stock condition</Text><select name="condition"><option value="SELLABLE"><Text>Sellable</Text></option><option value="DAMAGED"><Text>Damaged</Text></option></select></label>
      <label><Text>Approved store credit (PKR)</Text><input name="credit amount" inputMode="decimal" required /></label>
      <label><Text>Reason</Text><input name="reason" required maxLength={300} /></label>
    </InventoryForm>
  </CounterDetail>;
}
