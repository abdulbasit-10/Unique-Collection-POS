import { CounterDetail } from "../../features/presentation/counter-detail";
import { redirect } from "next/navigation";
import { database } from "../../prisma/client";
import { staffSession } from "../../features/access/session";
import { InventoryForm } from "../../features/inventory/form";
import { changeShift } from "../../features/shifts/actions";
import { money } from "../../features/checkout/model";

export default async function ShiftPage() {
  const session = await staffSession();
  if (!session) redirect("/sign-in");
  const scope = { locationId: session.counter.locationId, cashierId: session.staff.id };
  const [open, recent] = await Promise.all([
    database.counterShift.findFirst({ where: { ...scope, closedAt: null } }),
    database.counterShift.findFirst({ where: { ...scope, closedAt: { not: null } }, orderBy: { closedAt: "desc" } }),
  ]);
  const payments = recent ? await database.payment.groupBy({
    by: ["tenderId"], where: { sale: { shiftId: recent.id } }, orderBy: { tenderId: "asc" }, _sum: { amountPaisa: true },
  }) : [];
  const tenders = await database.tender.findMany({ where: { id: { in: payments.map(({ tenderId }) => tenderId) } } });
  const tenderNames = new Map(tenders.map(({ id, name }) => [id, name]));
  return <CounterDetail session={session} section="/shift" description="Open the drawer session, record cash movements and close with a cash count.">

    <div className="detail-status" data-open={Boolean(open)}>{open ? "Cash shift is open" : "Cash shift is closed"}</div>
    <div className="operations-grid">
      {!open && <InventoryForm action={changeShift.bind(null, "open")} title="Open shift" submit="Open shift">
        <label>Opening float (PKR)<input name="opening" inputMode="decimal" required /></label>
      </InventoryForm>}
      {open && <>
        <InventoryForm action={changeShift.bind(null, "cash")} title="Cash movement" submit="Save movement">
          <input name="shift" value={open.id} type="hidden" />
          <label>Direction<select name="direction"><option value="in">Cash in</option><option value="out">Cash out</option></select></label>
          <label>Amount (PKR)<input name="amount" inputMode="decimal" required /></label>
          <label>Reason<input name="reason" required maxLength={300} /></label>
        </InventoryForm>
        <InventoryForm action={changeShift.bind(null, "close")} title="Count and close" submit="Close shift">
          <input name="shift" value={open.id} type="hidden" />
          <div className="detail-denominations">{[5000, 1000, 500, 100, 75, 50, 20, 10, 5, 2, 1].map((value) => <label key={value}>Rs {value} count<input name={`rs-${value}`} inputMode="numeric" placeholder="0" /></label>)}</div>
        </InventoryForm>
      </>}
    </div>
    {recent && recent.expectedPaisa !== null && recent.countedPaisa !== null && <section className="operations-card">
      <h2>Latest Z-report</h2>
      <p>Opening float {money(Number(recent.openingPaisa))}</p>
      <p>Expected cash {money(Number(recent.expectedPaisa))}</p>
      <p>Counted cash {money(Number(recent.countedPaisa))}</p>
      <p>Over / short {money(Number(recent.countedPaisa - recent.expectedPaisa))}</p>
      {payments.map((payment) => <p key={payment.tenderId}>{tenderNames.get(payment.tenderId)} {money(Number(payment._sum?.amountPaisa ?? 0n))}</p>)}
    </section>}
  </CounterDetail>;
}
