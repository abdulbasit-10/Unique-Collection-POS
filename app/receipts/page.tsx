import Link from "next/link";
import { redirect } from "next/navigation";
import { database } from "../../prisma/client";
import { staffSession } from "../../features/access/session";
import { lineTotal, money, quantityLabel } from "../../features/checkout/model";
import { BarcodeImage, PrintButton } from "../../features/printing/print";

const date = new Intl.DateTimeFormat("en-PK", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Karachi" });

export default async function ReceiptPage({ searchParams }: { searchParams: Promise<{ receipt?: string }> }) {
  const session = await staffSession();
  if (!session) redirect("/sign-in");
  const { receipt } = await searchParams;
  const filter = { locationId: session.counter.locationId };
  const sale = receipt ? await database.sale.findFirst({
    where: { ...filter, receiptNumber: receipt.trim().toUpperCase() },
    include: { location: true, lines: { include: { variant: { include: { article: { include: { category: true } } } } } }, payments: { include: { tender: true } } },
  }) : null;
  const cashier = sale ? await database.staffAccount.findUnique({ where: { id: sale.cashierId }, select: { displayName: true } }) : null;
  const recent = !receipt ? await database.sale.findMany({
    where: filter, orderBy: { createdAt: "desc" }, take: 25,
    select: { receiptNumber: true, createdAt: true, totalPaisa: true },
  }) : [];
  return <main className="operations">
    <div className="no-print">
      <Link href="/">Back to checkout</Link>
      <h1>Receipts</h1>
      <form className="operations-form">
        <label>Scan or enter receipt number<input name="receipt" defaultValue={receipt} required maxLength={100} /></label>
        <button className="secondary">Find receipt</button>
      </form>
      {receipt && !sale && <p>No matching receipt in this store.</p>}
      {!receipt && recent.map((row) => <p key={row.receiptNumber}>
        <Link href={`/receipts?receipt=${encodeURIComponent(row.receiptNumber)}`}>{row.receiptNumber}</Link> · {date.format(row.createdAt)} · {money(Number(row.totalPaisa))}
      </p>)}
      {sale && <PrintButton />}
    </div>
    {sale && <article className="receipt-print">
      <h2>Unique Collection · {sale.location.name}</h2>
      <p>Receipt reprint · DUPLICATE</p>
      <p>{sale.receiptNumber}</p>
      <p>{date.format(sale.createdAt)} · {cashier?.displayName ?? sale.cashierId}</p>
      <table><thead><tr><th>Item</th><th>Qty</th><th>Amount</th></tr></thead><tbody>
        {sale.lines.map((line) => <tr key={line.id}><td>{line.description}</td><td>{quantityLabel(line.quantity.mul(100).toNumber(), line.variant.article.category.unit)}</td><td>{money(lineTotal(Number(line.unitPricePaisa), line.quantity.mul(100).toNumber()) - Number(line.discountPaisa) + Number(line.taxPaisa))}{line.taxPaisa > 0n && <small>Tax {money(Number(line.taxPaisa))}</small>}</td></tr>)}
      </tbody></table>
      <p>Discount {money(Number(sale.discountPaisa))}</p>
      <p>Tax {money(Number(sale.taxPaisa))}</p>
      <p>Total {money(Number(sale.totalPaisa))}</p>
      {sale.payments.map((payment) => <p key={payment.id}>{payment.tender.name} {money(Number(payment.amountPaisa))}{payment.receivedPaisa !== null && <small>Received {money(Number(payment.receivedPaisa))} · Change {money(Number(payment.receivedPaisa - payment.amountPaisa))}</small>}</p>)}
      <p>Return window: 7 days. Keep this receipt.</p>
      <BarcodeImage value={sale.receiptNumber} />
    </article>}
  </main>;
}

