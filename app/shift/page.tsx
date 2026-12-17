import { Text } from "../../features/presentation/language";
import { CounterDetail } from "../../features/presentation/counter-detail";
import { redirect } from "next/navigation";
import { database } from "../../prisma/client";
import { staffSession } from "../../features/access/session";
import { InventoryForm } from "../../features/inventory/form";
import { changeShift } from "../../features/shifts/actions";
import { money } from "../../features/checkout/model";
import { PrintButton } from "../../features/printing/print";
import { closedShiftReport } from "../../features/shifts/z-report";

export default async function ShiftPage() {
  const session = await staffSession();
  if (!session) redirect("/sign-in");
  const scope = { locationId: session.counter.locationId, cashierId: session.staff.id };
  const [open, recent] = await Promise.all([
    database.counterShift.findFirst({ where: { ...scope, closedAt: null } }),
    database.counterShift.findFirst({ where: { ...scope, closedAt: { not: null } }, orderBy: { closedAt: "desc" } }),
  ]);
  const report = recent ? await closedShiftReport(recent.id, scope.locationId) : null;
  const denominations = report?.denominations && typeof report.denominations === "object" && !Array.isArray(report.denominations)
    ? Object.entries(report.denominations).filter(([value, count]) => /^\d+$/.test(value) && typeof count === "number" && count > 0)
    : [];
  return <CounterDetail session={session} section="/shift" description="Open the drawer session, record cash movements and close with a cash count.">

    <div className="detail-status no-print" data-open={Boolean(open)}>{open ? "Cash shift is open" : "Cash shift is closed"}</div>
    <div className="operations-grid no-print">
      {!open && <InventoryForm action={changeShift.bind(null, "open")} title="Open shift" submit="Open shift">
        <label><Text>Opening float (PKR)</Text><input name="opening" inputMode="decimal" required /></label>
      </InventoryForm>}
      {open && <>
        <InventoryForm action={changeShift.bind(null, "cash")} title="Cash movement" submit="Save movement">
          <input name="shift" value={open.id} type="hidden" />
          <label><Text>Direction</Text><select name="direction"><option value="in"><Text>Cash in</Text></option><option value="out"><Text>Cash out</Text></option></select></label>
          <label><Text>Amount (PKR)</Text><input name="amount" inputMode="decimal" required /></label>
          <label><Text>Reason</Text><input name="reason" required maxLength={300} /></label>
        </InventoryForm>
        <InventoryForm action={changeShift.bind(null, "close")} title="Count and close" submit="Close shift">
          <input name="shift" value={open.id} type="hidden" />
          <div className="detail-denominations">{[5000, 1000, 500, 100, 75, 50, 20, 10, 5, 2, 1].map((value) => <label key={value}>Rs {value} count<input name={`rs-${value}`} inputMode="numeric" placeholder="0" /></label>)}</div>
        </InventoryForm>
      </>}
    </div>
    {report && recent && recent.expectedPaisa !== null && recent.countedPaisa !== null && <section className="operations-card">
      <h2><Text>Latest Z-report</Text></h2>
      <p>{session.staff.displayName} · {session.counter.name}</p>
      <PrintButton />
      <table><tbody>
        <tr><th><Text>Opening float</Text></th><td>{money(Number(recent.openingPaisa))}</td><th><Text>Cash in</Text></th><td>{money(Number(report.cashIn))}</td></tr>
        <tr><th><Text>Expected cash</Text></th><td>{money(Number(recent.expectedPaisa))}</td><th><Text>Cash out</Text></th><td>{money(Number(report.cashOut))}</td></tr>
        <tr><th><Text>Counted cash</Text></th><td>{money(Number(recent.countedPaisa))}</td><th><Text>Over / short</Text></th><td>{money(Number(recent.countedPaisa - recent.expectedPaisa))}</td></tr>
        {report.offlineCashAfterClose > 0n && <tr><th><Text>Offline cash posted after close</Text></th><td>{money(Number(report.offlineCashAfterClose))}</td><th><Text>Reconciled over / short</Text></th><td>{money(Number(recent.countedPaisa - recent.expectedPaisa - report.offlineCashAfterClose))}</td></tr>}
        <tr><th><Text>Sales recorded</Text></th><td>{report.sales._count}</td><th><Text>Sales total</Text></th><td>{money(Number(report.sales._sum.totalPaisa ?? 0n))}</td></tr>
        <tr><th><Text>Returns / voids</Text></th><td>{report.returns} / {report.voids}</td><th><Text>Refund total</Text></th><td>{money(Number(report.refunds))}</td></tr>
        <tr><th><Text>Discounts</Text></th><td>{money(Number(report.sales._sum.discountPaisa ?? 0n))}</td><th><Text>Sales tax</Text></th><td>{money(Number(report.sales._sum.taxPaisa ?? 0n))}</td></tr>
      </tbody></table>
      <table><thead><tr><th><Text>Tender</Text></th><th><Text>Applied to sales</Text></th><th><Text>Refunded</Text></th><th><Text>Net</Text></th></tr></thead><tbody>
        {report.tenders.map((row) => <tr key={row.id}><td>{row.name}</td><td>{money(Number(row.collected))}</td><td>{money(Number(row.refunded))}</td><td>{money(Number(row.collected - row.refunded))}</td></tr>)}
      </tbody></table>
      {report.udhaarCollections.length > 0 && <table><thead><tr><th><Text>Udhaar collections</Text></th><th><Text>Amount</Text></th></tr></thead><tbody>
        {report.udhaarCollections.map((row) => <tr key={row.id}><td>{row.name}</td><td>{money(Number(row.amount))}</td></tr>)}
      </tbody></table>}
      {denominations.length > 0 && <table><thead><tr><th><Text>Denomination</Text></th><th><Text>Counted</Text></th></tr></thead><tbody>
        {denominations.map(([value, count]) => <tr key={value}><td>Rs {value}</td><td>{String(count)}</td></tr>)}
      </tbody></table>}
    </section>}
  </CounterDetail>;
}
