import { Text } from "../../../features/presentation/language";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { database } from "../../../prisma/client";
import { staffSession } from "../../../features/access/session";
import { money } from "../../../features/checkout/model";
import { CounterDetail } from "../../../features/presentation/counter-detail";
import { BarcodeImage, PrintButton } from "../../../features/printing/print";

export default async function VoucherPage({ searchParams }: { searchParams: Promise<{ return?: string; unreceipted?: string }> }) {
  const session = await staffSession();
  if (!session) redirect("/sign-in");
  const { return: receipted, unreceipted } = await searchParams;
  const returnId = receipted ?? unreceipted;
  if (!returnId || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(returnId)) notFound();
  const voucher = await database.storeCreditVoucher.findFirst({
    where: {
      ...(receipted ? { returnId } : { unreceiptedReturnId: returnId }), locationId: session.counter.locationId,
      ...(session.staff.role === "CASHIER" && { saleReturn: { actorId: session.staff.id } }),
    },
    include: { saleReturn: { include: { sale: { select: { receiptNumber: true } } } } },
  });
  if (!voucher) notFound();

  return <CounterDetail session={session} section="/returns" title="Store credit voucher" description="Print this voucher for the customer to redeem at checkout.">
    <div className="detail-actions no-print">
      <Link href={voucher.saleReturn ? `/returns?receipt=${encodeURIComponent(voucher.saleReturn.sale.receiptNumber)}` : "/returns"} className="secondary"><Text>Back to returns</Text></Link>
      <PrintButton />
      {voucher.remainingPaisa > 0n && <Link href={receipted ? `/?exchange=${encodeURIComponent(returnId)}` : `/?exchange=${encodeURIComponent(returnId)}&withoutReceipt=yes`} className="primary"><Text>Apply credit to an exchange</Text></Link>}
    </div>
    <article className="receipt-print">
      <h2>Unique Collection</h2>
      <p><Text>Store credit voucher</Text></p>
      <p><Text>Original value</Text> <strong>{money(Number(voucher.issuedPaisa))}</strong></p>
      <p><Text>Available credit</Text> <strong>{money(Number(voucher.remainingPaisa))}</strong></p>
      <p>{voucher.saleReturn ? `Sale receipt ${voucher.saleReturn.sale.receiptNumber}` : "Approved return without a receipt"}</p>
      <BarcodeImage value={voucher.code} />
      <p>{voucher.code}</p>
      <small><Text>Present this voucher at checkout.</Text></small>
    </article>
  </CounterDetail>;
}
