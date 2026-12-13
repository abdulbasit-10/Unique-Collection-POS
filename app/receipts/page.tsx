import { CounterDetail } from "../../features/presentation/counter-detail";
import Link from "next/link";
import { redirect } from "next/navigation";
import { database } from "../../prisma/client";
import { staffSession } from "../../features/access/session";
import { lineTotal, money, quantityLabel } from "../../features/checkout/model";
import { BarcodeImage, PrintButton } from "../../features/printing/print";

const date = new Intl.DateTimeFormat("en-PK", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Karachi" });
const tendersUrdu: Record<string, string> = { Cash: "نقد", Card: "کارڈ", "Bank transfer": "بینک منتقلی" };

function ReceiptLabel({ english, urdu }: { english: string; urdu: string }) {
  return <span className="receipt-label"><span>{english}</span><span lang="ur" dir="rtl">{urdu}</span></span>;
}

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
  return <CounterDetail session={session} section="/receipts" description="Find a completed sale, review payment details and reprint its receipt.">
    <div className="no-print operations-card detail-filter">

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
      <p><ReceiptLabel english="Receipt reprint · DUPLICATE" urdu="رسید کی نقل" /></p>
      <p>{sale.receiptNumber}</p>
      <p>{date.format(sale.createdAt)} · {cashier?.displayName ?? sale.cashierId}</p>
      {process.env.POS_RECEIPT_ADDRESS && <p>{process.env.POS_RECEIPT_ADDRESS}</p>}
      {process.env.POS_RECEIPT_NTN && <p>NTN {process.env.POS_RECEIPT_NTN}</p>}
      {process.env.POS_RECEIPT_STRN && <p>STRN {process.env.POS_RECEIPT_STRN}</p>}
      <table><thead><tr><th><ReceiptLabel english="Item" urdu="شے" /></th><th><ReceiptLabel english="Qty" urdu="مقدار" /></th><th><ReceiptLabel english="Amount" urdu="رقم" /></th></tr></thead><tbody>
        {sale.lines.map((line) => <tr key={line.id}><td>{line.description}</td><td>{quantityLabel(line.quantity.mul(100).toNumber(), line.variant.article.category.unit)}</td><td>{money(lineTotal(Number(line.unitPricePaisa), line.quantity.mul(100).toNumber()) - Number(line.discountPaisa) + Number(line.taxPaisa))}{line.discountPaisa > 0n && <small>Discount {money(Number(line.discountPaisa))}</small>}{line.taxPaisa > 0n && <small>Tax {money(Number(line.taxPaisa))}</small>}</td></tr>)}
      </tbody></table>
      <p className="receipt-summary"><ReceiptLabel english="Discount" urdu="رعایت" /> {money(Number(sale.discountPaisa))}</p>
      <p className="receipt-summary"><ReceiptLabel english="Tax" urdu="ٹیکس" /> {money(Number(sale.taxPaisa))}</p>
      <p className="receipt-summary"><ReceiptLabel english="Total" urdu="کل رقم" /> <strong>{money(Number(sale.totalPaisa))}</strong></p>
      {sale.payments.map((payment) => <p key={payment.id}>{tendersUrdu[payment.tender.name] ? <ReceiptLabel english={payment.tender.name} urdu={tendersUrdu[payment.tender.name]} /> : payment.tender.name} {money(Number(payment.amountPaisa))}{payment.receivedPaisa !== null && <small>Received {money(Number(payment.receivedPaisa))} · Change {money(Number(payment.receivedPaisa - payment.amountPaisa))}</small>}</p>)}
      <p><ReceiptLabel english="Keep this receipt for returns." urdu="واپسی کے لیے یہ رسید سنبھال کر رکھیں۔" /></p>
      <BarcodeImage value={sale.receiptNumber} />
    </article>}
  </CounterDetail>;
}
