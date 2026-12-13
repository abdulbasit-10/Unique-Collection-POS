import { CounterDetail } from "../../../features/presentation/counter-detail";
import Link from "next/link";
import { redirect } from "next/navigation";
import { database } from "../../../prisma/client";
import { staffSession } from "../../../features/access/session";
import { money } from "../../../features/checkout/model";
import { BarcodeImage, PrintButton } from "../../../features/printing/print";

const normalizeSize = (input: string | undefined, fallback: number) => {
  const value = Number(input);
  return Number.isInteger(value) && value >= 20 && value <= 150 ? value : fallback;
};

export default async function LabelPage({ searchParams }: { searchParams: Promise<{ purchase?: string; barcode?: string; copies?: string; width?: string; height?: string; noPrice?: string }> }) {
  const session = await staffSession();
  if (!session) redirect("/sign-in");
  if (session.staff.role === "CASHIER") redirect("/");
  const params = await searchParams;
  const locationId = session.counter.locationId;
  const purchase = params.purchase ? await database.purchase.findFirst({
    where: { id: params.purchase, locationId }, include: { lines: true },
  }) : null;
  const width = normalizeSize(params.width, 40);
  const height = normalizeSize(params.height, 30);
  const barcodeFilter = { source: "OWN", OR: [{ rollId: null }, { roll: { locationId } }] };
  const sources = purchase ? await database.barcode.findMany({
    where: { ...barcodeFilter, OR: purchase.lines.map(({ variantId, rollId }) => ({ variantId, rollId })) },
    include: { variant: { include: { article: { include: { brand: true } } } }, roll: true },
  }) : params.barcode ? await database.barcode.findMany({
    where: { ...barcodeFilter, code: params.barcode },
    include: { variant: { include: { article: { include: { brand: true } } } }, roll: true },
  }) : [];
  const copies = Number(params.copies ?? 1);
  const labels = sources.flatMap((source) => {
    const count = purchase ? purchase.lines.filter((line) => line.variantId === source.variantId && line.rollId === source.rollId)
      .reduce((sum, line) => sum + (line.rollId ? 1 : line.quantity.toNumber()), 0) : copies;
    return [{ source, count }];
  });
  const valid = labels.length > 0 && labels.every(({ count }) => Number.isInteger(count) && count > 0)
    && labels.reduce((sum, { count }) => sum + count, 0) <= 1000;
  return <CounterDetail session={session} section="/inventory" description="Preview, size and print labels by barcode or goods receipt." title="Barcode labels">
    <div className="no-print operations-card detail-filter">
      <Link href="/inventory">Back to inventory</Link>
      <form className="operations-form">
        {purchase ? <input type="hidden" name="purchase" value={purchase.id} /> : <>
          <label>POS barcode<input name="barcode" defaultValue={params.barcode} required /></label>
          <label>Copies<input name="copies" type="number" defaultValue={params.copies ?? "1"} min="1" max="1000" /></label>
        </>}
        <label>Width (mm)<input name="width" type="number" defaultValue={width} min="20" max="150" /></label>
        <label>Height (mm)<input name="height" type="number" defaultValue={height} min="20" max="150" /></label>
        <label><input type="checkbox" name="noPrice" value="1" defaultChecked={params.noPrice === "1"} /> Hide price</label>
        <button className="secondary">Preview labels</button>
      </form>
      {valid ? <PrintButton /> : (params.barcode || params.purchase) && <p>Check barcode, goods receipt or quantity. Print up to 1,000 labels per job.</p>}
    </div>
    <div className="print-labels">{valid && labels.flatMap(({ source, count }) => Array.from({ length: count }, (_, index) => (
      <article className="print-label" key={`${source.code}-${index}`} style={{ width: `${width}mm`, minHeight: `${height}mm` }}>
        <strong>{source.variant.article.brand?.name ?? "Unique Collection"}</strong>
        <span>{source.variant.article.designNumber} {source.roll?.reference ?? source.variant.sku}</span>
        {params.noPrice !== "1" && <span>{money(Number(source.variant.article.retailPricePaisa))}</span>}
        <BarcodeImage value={source.code} />
        <span>{source.code}</span>
      </article>
    )))}</div>
  </CounterDetail>;
}
