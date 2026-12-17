import Link from "next/link";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { randomUUID } from "node:crypto";
import { staffSession } from "../../features/access/session";
import { customerPhoneKey } from "../../features/checkout/customer-phone";
import { money } from "../../features/checkout/model";
import { changeCustomerCredit, findCustomer, updateCustomer, updateReminderTemplate } from "../../features/customers/actions";
import { customerOverview } from "../../features/customers/customers";
import { creditOverview } from "../../features/customers/credit";
import { defaultReminderTemplate, reminderTemplateMax, whatsappNumber } from "../../features/customers/whatsapp";
import { isCustomerCredit, isStoreCredit } from "../../features/payments/tender";
import { InventoryForm } from "../../features/inventory/form";
import { CounterDetail } from "../../features/presentation/counter-detail";
import { Text } from "../../features/presentation/language";
import { database } from "../../prisma/client";

const date = new Intl.DateTimeFormat("en-PK", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Karachi" });

export default async function CustomersPage({ searchParams }: { searchParams: Promise<{ customer?: string; lookup?: string; reminder?: string }> }) {
  const session = await staffSession();
  if (!session) redirect("/sign-in");
  if (session.staff.role === "CASHIER") redirect("/");
  const locationId = session.counter.locationId;
  const { customer, lookup, reminder } = await searchParams;
  const reminderSettings = session.staff.role === "OWNER" ? await database.location.findUnique({ where: { id: locationId }, select: { udhaarReminderTemplate: true } }) : null;
  const selected = typeof customer === "string" && /^[0-9a-f-]{36}$/i.test(customer) ?
    await database.customer.findFirst({ where: { id: customer, locationId }, select: { phone: true } }) : null;
  const previousLookup = lookup === "1" ? (await cookies()).get(`uc_customer_lookup_${session.staff.id}_${session.counter.id}`)?.value : undefined;
  const phone = selected?.phone ?? customerPhoneKey(previousLookup ?? "");
  const profile = phone ? await customerOverview(locationId, phone) : null;
  const customerRecord = profile?.customer;
  const [credit, tenders] = customerRecord ? await Promise.all([
    creditOverview(locationId, customerRecord.id), database.tender.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]) : [null, []];
  const collectionMethods = tenders.filter(({ name }) => !isStoreCredit(name) && !isCustomerCredit(name));
  const directory = profile ? [] : await database.customer.findMany({ where: { locationId }, orderBy: [{ name: "asc" }, { id: "asc" }], take: 50 });

  return <CounterDetail session={session} section="/customers" description="Find customers by phone and review their purchases.">
    {reminder === "unavailable" && <p role="status"><Text>Reminder unavailable. Check the customer's phone and outstanding balance.</Text></p>}
    <InventoryForm title="Find customer" submit="Find customer" action={findCustomer}>
      <label><Text>Customer phone</Text><input name="phone" dir="ltr" type="tel" maxLength={24} required /></label>
    </InventoryForm>
    {customerRecord && credit && <>
      <section className="operations-card"><h2><Text>Udhaar account</Text></h2>
        <p><Text>Outstanding balance</Text> {money(Number(credit.outstanding))}</p>
        <p><Text>Credit limit</Text> {money(Number(customerRecord.creditLimitPaisa))}</p>
        {credit.outstanding > 0n && whatsappNumber(customerRecord.phone) &&
          <a className="secondary no-print" href={`/customers/udhaar-reminder?customer=${encodeURIComponent(customerRecord.id)}`} target="_blank" rel="noopener noreferrer"><Text>Open udhaar reminder in WhatsApp</Text></a>}
        {credit.outstanding > 0n && !whatsappNumber(customerRecord.phone) && <p><Text>A valid international phone is required for WhatsApp.</Text></p>}
      </section>
      <InventoryForm title="Customer credit limit" submit="Save credit limit" action={changeCustomerCredit.bind(null, "limit")}>
        <input type="hidden" name="customer" value={customerRecord.id} />
        <label><Text>Credit limit</Text><input name="credit limit" type="number" min="0" max="999999999.99" step="0.01" defaultValue={Number(customerRecord.creditLimitPaisa) / 100} required /></label>
      </InventoryForm>
      {credit.receipts.length > 0 && <InventoryForm title="Record udhaar payment" submit="Save payment" action={changeCustomerCredit.bind(null, "payment")}>
        <input type="hidden" name="customer" value={customerRecord.id} />
        <input type="hidden" name="payment ID" value={randomUUID()} />
        <label><Text>Outstanding receipt</Text><select name="sale" required><option value="">Select receipt</option>{credit.receipts.map((row) =>
          <option key={row.id} value={row.id}>{row.receiptNumber} · {money(Number(row.outstanding))}</option>)}</select></label>
        <label><Text>Amount (PKR)</Text><input name="amount" type="number" min="0.01" max="999999999.99" step="0.01" required /></label>
        <label><Text>Payment method</Text><select name="tender" required><option value="">Select payment method</option>{collectionMethods.map((row) =>
          <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
        <label><Text>Reference</Text><input name="reference" maxLength={100} /></label>
      </InventoryForm>}
      <section className="operations-card"><h2><Text>Udhaar history</Text></h2>
        <table><thead><tr><th><Text>Recorded</Text></th><th><Text>Receipts</Text></th><th><Text>Type</Text></th><th><Text>Amount</Text></th><th><Text>Payment method</Text></th><th><Text>Reference</Text></th></tr></thead>
          <tbody>{credit.entries.map((row) => <tr key={row.id}><td>{date.format(row.createdAt)}</td>
            <td><Link href={`/receipts?receipt=${encodeURIComponent(row.sale.receiptNumber)}`}><bdi>{row.sale.receiptNumber}</bdi></Link></td>
            <td><Text>{row.kind === "SALE" ? "Sale on credit" : row.kind === "PAYMENT" ? "Payment received" : "Credit return"}</Text></td>
            <td>{money(Number(row.amountPaisa))}</td><td>{row.tender?.name ?? "—"}</td><td>{row.reference ?? "—"}</td></tr>)}</tbody></table>
      </section>
    </>}
    <InventoryForm key={phone ?? "new"} title={profile?.customer ? "Edit customer profile" : "Create customer profile"} submit="Save customer" action={updateCustomer}>
      <label><Text>Customer phone</Text><input name="phone" dir="ltr" type="tel" defaultValue={phone ?? ""} maxLength={24} readOnly={Boolean(phone)} required /></label>
      <label><Text>Name</Text><input name="name" defaultValue={profile?.customer?.name ?? ""} maxLength={100} required /></label>
      <label><Text>City (optional)</Text><input name="city" defaultValue={profile?.customer?.city ?? ""} maxLength={100} /></label>
    </InventoryForm>
    {profile ? <section className="operations-card">
      <h2><Text>Purchase history</Text></h2>
      <p><Text>Available credit from receipt returns</Text> {money(Number(profile.availableVoucherPaisa))}</p>
      {profile.sales.length > 0 ? <table><thead><tr><th><Text>Receipts</Text></th><th><Text>Recorded</Text></th><th><Text>Amount</Text></th></tr></thead><tbody>
        {profile.sales.map((sale) => <tr key={sale.receiptNumber}><td><Link href={`/receipts?receipt=${encodeURIComponent(sale.receiptNumber)}`}><bdi>{sale.receiptNumber}</bdi></Link></td><td>{date.format(sale.createdAt)}</td><td>{money(Number(sale.totalPaisa))}</td></tr>)}
      </tbody></table> : <p><Text>No purchases found.</Text></p>}
    </section> : <section className="operations-card"><h2><Text>Customer directory</Text></h2>
      {directory.map((entry) => <p key={entry.id}><Link href={`/customers?customer=${encodeURIComponent(entry.id)}`}>{entry.name}</Link>{entry.city && <> · {entry.city}</>}</p>)}
      {!directory.length && <p><Text>No customer profiles yet.</Text></p>}
    </section>}
    {reminderSettings && <details className="operations-card no-print"><summary><Text>WhatsApp reminder settings</Text></summary>
      <InventoryForm title="Udhaar reminder template" submit="Save reminder template" action={updateReminderTemplate}>
        <label><Text>Reminder message</Text><textarea name="template" rows={4} maxLength={reminderTemplateMax} required defaultValue={reminderSettings.udhaarReminderTemplate ?? defaultReminderTemplate} /></label>
        <p><Text>Use placeholders for customer, store and balance. Balance is required.</Text> <bdi>{"{customer} {store} {balance}"}</bdi></p>
      </InventoryForm>
    </details>}
  </CounterDetail>;
}
