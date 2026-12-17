import { Text } from "../../features/presentation/language";
import { may } from "../../features/access/permissions";
import { CounterDetail } from "../../features/presentation/counter-detail";
import Link from "next/link";
import { redirect } from "next/navigation";
import { database } from "../../prisma/client";
import { staffSession } from "../../features/access/session";
import { lineTotal, money, quantityLabel } from "../../features/checkout/model";
import { BarcodeImage, PrintButton, PrintOnCompletion, UrduPrintText } from "../../features/printing/print";
import { printSettings } from "../../features/printing/settings";
import { savePrintSettings } from "../../features/printing/settings-action";
import { isStoreCredit } from "../../features/payments/tender";
import { printAgentConfig } from "../../features/printing/agent-config";
import { whatsappReceipt } from "../../features/customers/whatsapp";

const date = new Intl.DateTimeFormat("en-PK", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Karachi" });
const tendersUrdu: Record<string, string> = { Cash: "نقد", Card: "کارڈ", "Bank transfer": "بینک منتقلی" };

function ReceiptLabel({ english, urdu }: { english: string; urdu: string }) {
  return <span className="receipt-label"><span>{english}</span><UrduPrintText text={urdu} /></span>;
}

export default async function ReceiptPage({ searchParams }: { searchParams: Promise<{ receipt?: string; completed?: string; drawer?: string }> }) {
  const session = await staffSession();
  if (!session) redirect("/sign-in");
  const { receipt, completed, drawer } = await searchParams;
  const agent = printAgentConfig();
  const settings = (await printSettings(session.counter.id)).receipt;
  const filter = { locationId: session.counter.locationId };
  const sale = receipt ? await database.sale.findFirst({
    where: { ...filter, receiptNumber: receipt.trim().toUpperCase() },
    include: { location: true, salesperson: { select: { displayName: true } }, lines: { include: { variant: { include: { article: { include: { category: true } } } } } }, payments: { include: { tender: true } } },
  }) : null;
  const cashier = sale ? await database.staffAccount.findUnique({ where: { id: sale.cashierId }, select: { displayName: true } }) : null;
  const whatsapp = sale ? whatsappReceipt(sale.customerPhone, settings.header, sale.receiptNumber, money(Number(sale.totalPaisa))) : null;
  const original = Boolean(sale && completed === "1" && sale.cashierId === session.staff.id && Date.now() - +sale.createdAt < 300_000);
  const recent = !receipt ? await database.sale.findMany({
    where: filter, orderBy: { createdAt: "desc" }, take: 25,
    select: { receiptNumber: true, createdAt: true, totalPaisa: true },
  }) : [];
  return <CounterDetail session={session} section="/receipts" description="Find a completed sale, review payment details and reprint its receipt.">
    <div className="no-print operations-card detail-filter">

      <form className="operations-form">
        <label><Text>Scan or enter receipt number</Text><input name="receipt" defaultValue={receipt} required maxLength={100} /></label>
        <button className="secondary"><Text>Find receipt</Text></button>
      </form>
      {receipt && !sale && <p><Text>No matching receipt in this store.</Text></p>}
      {!receipt && recent.map((row) => <p key={row.receiptNumber}>
        <Link href={`/receipts?receipt=${encodeURIComponent(row.receiptNumber)}`}>{row.receiptNumber}</Link> · {date.format(row.createdAt)} · {money(Number(row.totalPaisa))}
      </p>)}
      {sale && <div className="detail-actions"><PrintButton agent={agent} receipt={sale.receiptNumber} /><Link className="secondary" href="/"><Text>Back to checkout</Text></Link></div>}
      {whatsapp && <a className="secondary" href={whatsapp} target="_blank" rel="noopener noreferrer"><Text>Open receipt draft in WhatsApp</Text></a>}
      {original && drawer === "unavailable" && <p role="status"><Text>Cash drawer could not be confirmed.</Text></p>}
      {may(session.staff.role, "printTemplates") && <details><summary><Text>Receipt template</Text></summary>
        <form action={savePrintSettings} className="operations-form">
          <input type="hidden" name="part" value="receipt" />
          <label><Text>Shop heading</Text><input name="header" defaultValue={settings.header} required maxLength={80} /></label>
          <label><Text>Paper width (mm)</Text><input name="width" type="number" min="20" max="150" defaultValue={settings.width} required /></label>
          <label><Text>Return policy</Text><textarea name="policy" defaultValue={settings.policy} maxLength={240} /></label>
          <label><input type="checkbox" name="autoPrint" defaultChecked={settings.autoPrint} /> <Text>Print after each sale</Text></label>
          <button className="secondary"><Text>Save receipt template</Text></button>
        </form>
      </details>}
    </div>
    {sale && <article className="receipt-print" style={{ width: `min(100%, ${settings.width}mm)` }}>
      {original && settings.autoPrint && <PrintOnCompletion key={sale.id} agent={agent} receipt={sale.receiptNumber} />}
      <h2>{settings.header} · {sale.location.name}</h2>
      {!original && <p><ReceiptLabel english="Receipt reprint · DUPLICATE" urdu="رسید کی نقل" /></p>}
      <p>{sale.receiptNumber}</p>
      <p>{date.format(sale.createdAt)} · {cashier?.displayName ?? sale.cashierId}</p>
      {sale.salesperson && <p><Text>Salesperson</Text> {sale.salesperson.displayName}</p>}
      {process.env.POS_RECEIPT_ADDRESS && <p>{process.env.POS_RECEIPT_ADDRESS}</p>}
      {process.env.POS_RECEIPT_NTN && <p>NTN {process.env.POS_RECEIPT_NTN}</p>}
      {process.env.POS_RECEIPT_STRN && <p>STRN {process.env.POS_RECEIPT_STRN}</p>}
      <table><thead><tr><th><ReceiptLabel english="Item" urdu="شے" /></th><th><ReceiptLabel english="Qty" urdu="مقدار" /></th><th><ReceiptLabel english="Amount" urdu="رقم" /></th></tr></thead><tbody>
        {sale.lines.map((line) => <tr key={line.id}><td>{line.description}</td><td>{quantityLabel(line.quantity.mul(100).toNumber(), line.variant.article.category.unit)}</td><td>{money(lineTotal(Number(line.unitPricePaisa), line.quantity.mul(100).toNumber()) - Number(line.discountPaisa) + Number(line.taxPaisa))}{line.discountPaisa > 0n && <small><Text>Discount</Text> {money(Number(line.discountPaisa))}</small>}{line.taxPaisa > 0n && <small><Text>Tax</Text> {money(Number(line.taxPaisa))}</small>}</td></tr>)}
      </tbody></table>
      <p className="receipt-summary"><ReceiptLabel english="Discount" urdu="رعایت" /> {money(Number(sale.discountPaisa))}</p>
      <p className="receipt-summary"><ReceiptLabel english="Tax" urdu="ٹیکس" /> {money(Number(sale.taxPaisa))}</p>
      <p className="receipt-summary"><ReceiptLabel english="Total" urdu="کل رقم" /> <strong>{money(Number(sale.totalPaisa))}</strong></p>
      {sale.payments.map((payment) => <p key={payment.id}>{tendersUrdu[payment.tender.name] ? <ReceiptLabel english={payment.tender.name} urdu={tendersUrdu[payment.tender.name]} /> : payment.tender.name} {money(Number(payment.amountPaisa))}{payment.receivedPaisa !== null && <small><Text>Received</Text> {money(Number(payment.receivedPaisa))} · Change {money(Number(payment.receivedPaisa - payment.amountPaisa))}</small>}{payment.reference && !isStoreCredit(payment.tender.name) && <small><Text>Reference</Text> {payment.reference}</small>}</p>)}
      {sale.fiscalFeePaisa > 0n && <p><Text>Fiscal fee</Text> {money(Number(sale.fiscalFeePaisa))}</p>}
      {sale.fiscalInvoiceNumber && <p><Text>FBR invoice</Text> {sale.fiscalInvoiceNumber}</p>}
      {sale.fiscalPosId && <p><Text>FBR POS</Text> {sale.fiscalPosId}</p>}
      {settings.policy && <p><ReceiptLabel english={settings.policy} urdu="واپسی کے لیے یہ رسید سنبھال کر رکھیں۔" /></p>}
      <BarcodeImage value={sale.receiptNumber} />
    </article>}
  </CounterDetail>;
}
