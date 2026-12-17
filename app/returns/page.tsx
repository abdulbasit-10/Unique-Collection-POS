import { Text } from "../../features/presentation/language";
import { may } from "../../features/access/permissions";
import Link from "next/link";
import { CounterDetail } from "../../features/presentation/counter-detail";
import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { database } from "../../prisma/client";
import { staffSession } from "../../features/access/session";
import { InventoryForm } from "../../features/inventory/form";
import { returnSale, voidSale } from "../../features/returns/actions";

export default async function ReturnsPage({ searchParams }: { searchParams: Promise<{ receipt?: string }> }) {
  const session = await staffSession();
  if (!session) redirect("/sign-in");
  const { receipt } = await searchParams;
  const sale = receipt ? await database.sale.findFirst({
    where: { locationId: session.counter.locationId, receiptNumber: receipt.trim().toUpperCase() },
    include: { lines: { include: { returns: true } }, creditEntries: { where: { kind: "SALE" }, select: { id: true }, take: 1 } },
  }) : null;
  const vouchers = sale ? await database.storeCreditVoucher.findMany({
    where: { locationId: session.counter.locationId, saleReturn: {
      saleId: sale.id, ...(session.staff.role === "CASHIER" && { actorId: session.staff.id }),
    } },
    select: { returnId: true, createdAt: true },
    orderBy: { createdAt: "desc" },
  }) : [];
  return <CounterDetail session={session} section="/returns" description="Find the original sale before recording a refund or returning items to stock.">
    {may(session.staff.role, "returnOverrides") && <div className="detail-actions"><Link className="secondary" href="/returns/unreceipted"><Text>Return without receipt</Text></Link></div>}

    <section className="operations-card detail-narrow">
      <h2><Text>Find original sale</Text></h2>
      <form className="operations-form">
        <label><Text>Scan or enter receipt number</Text><input name="receipt" defaultValue={receipt} required /></label>
        <button className="primary"><Text>Find sale</Text></button>
      </form>
      {receipt && !sale && <p className="notice" role="status"><Text>No matching sale.</Text></p>}
    </section>
    {vouchers.length > 0 && <section className="operations-card"><h2><Text>Issued vouchers</Text></h2>
      {vouchers.map((voucher) => voucher.returnId && <p key={voucher.returnId}><Link href={`/returns/voucher?return=${encodeURIComponent(voucher.returnId)}`}><Text>View voucher</Text></Link> · {voucher.createdAt.toLocaleString("en-PK", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Karachi" })}</p>)}
    </section>}
    {sale && may(session.staff.role, "returnOverrides") && !sale.lines.some((line) => line.returns.length) && <details className="operations-card">
      <summary><Text>Void sale</Text></summary>
      <p><Text>Reverse the whole sale against its original tenders while the original cash shift is still open.</Text></p>
      <InventoryForm action={voidSale} title="Void reason" submit="Confirm void">
        <input type="hidden" name="receipt" value={sale.receiptNumber} />
        <input type="hidden" name="return ID" value={randomUUID()} />
        <label><Text>Reason</Text><input name="reason" required maxLength={300} /></label>
      </InventoryForm>
    </details>}
    {sale && <InventoryForm action={returnSale} title={`Refund ${sale.receiptNumber}`} submit="Save return">
      {sale.creditEntries.length > 0 && <p><Text>This return reduces any unpaid udhaar on the receipt before refunding money.</Text></p>}
      <input type="hidden" name="receipt" value={sale.receiptNumber} />
      <input type="hidden" name="return ID" value={randomUUID()} />
      {sale.lines.map((line) => {
        const available = line.returns.reduce((sum, item) => sum.sub(item.quantity), line.quantity);
        if (available.lte(0)) return <p key={line.id}>{line.description} · fully returned</p>;
        return <fieldset key={line.id}><legend>{line.description} · {available.toFixed()} remaining</legend>
          <label><Text>Return quantity</Text><input name={line.id} type="number" min="0" max={available.toFixed()} step="0.01" /></label>
          <label><Text>Stock condition</Text><select name={`${line.id}-condition`}><option value="SELLABLE"><Text>Sellable</Text></option><option value="DAMAGED"><Text>Damaged</Text></option></select></label>
        </fieldset>;
      })}
      <label><Text>Refund method</Text><select name="refund method"><option value="original"><Text>Original tender</Text></option><option value="cash"><Text>Cash</Text></option><option value="credit"><Text>Store credit voucher</Text></option></select></label>
      <label><Text>Reason</Text><input name="reason" required maxLength={300} /></label>
    </InventoryForm>}
  </CounterDetail>;
}
