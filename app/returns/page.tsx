import { CounterDetail } from "../../features/presentation/counter-detail";
import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { database } from "../../prisma/client";
import { staffSession } from "../../features/access/session";
import { InventoryForm } from "../../features/inventory/form";
import { returnSale } from "../../features/returns/actions";

export default async function ReturnsPage({ searchParams }: { searchParams: Promise<{ receipt?: string }> }) {
  const session = await staffSession();
  if (!session) redirect("/sign-in");
  const { receipt } = await searchParams;
  const sale = receipt ? await database.sale.findFirst({
    where: { locationId: session.counter.locationId, receiptNumber: receipt.trim().toUpperCase() },
    include: { lines: { include: { returns: true } } },
  }) : null;
  return <CounterDetail session={session} section="/returns" description="Find the original sale before recording a refund or returning items to stock.">

    <section className="operations-card detail-narrow">
      <h2>Find original sale</h2>
      <form className="operations-form">
        <label>Scan or enter receipt number<input name="receipt" defaultValue={receipt} required /></label>
        <button className="primary">Find sale</button>
      </form>
      {receipt && !sale && <p className="notice" role="status">No matching sale.</p>}
    </section>
    {sale && <InventoryForm action={returnSale} title={`Refund ${sale.receiptNumber}`} submit="Save return">
      <input type="hidden" name="receipt" value={sale.receiptNumber} />
      <input type="hidden" name="return ID" value={randomUUID()} />
      {sale.lines.map((line) => {
        const available = line.returns.reduce((sum, item) => sum.sub(item.quantity), line.quantity);
        if (available.lte(0)) return <p key={line.id}>{line.description} · fully returned</p>;
        return <fieldset key={line.id}><legend>{line.description} · {available.toFixed()} remaining</legend>
          <label>Return quantity<input name={line.id} type="number" min="0" max={available.toFixed()} step="0.01" /></label>
          <label>Stock condition<select name={`${line.id}-condition`}><option value="SELLABLE">Sellable</option><option value="DAMAGED">Damaged</option></select></label>
        </fieldset>;
      })}
      <label>Refund method<select name="refund method"><option value="original">Original tender</option><option value="cash">Cash</option></select></label>
      <label>Reason<input name="reason" required maxLength={300} /></label>
    </InventoryForm>}
  </CounterDetail>;
}
