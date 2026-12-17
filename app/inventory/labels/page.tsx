import { Text } from "../../../features/presentation/language";
import { may } from "../../../features/access/permissions";
import { CounterDetail } from "../../../features/presentation/counter-detail";
import Link from "next/link";
import { redirect } from "next/navigation";
import { database } from "../../../prisma/client";
import { staffSession } from "../../../features/access/session";
import { money } from "../../../features/checkout/model";
import { BarcodeImage, PrintButton, UrduPrintText } from "../../../features/printing/print";
import { printSettings, printSize } from "../../../features/printing/settings";
import { savePrintSettings } from "../../../features/printing/settings-action";

const hasUrdu = (value: string) => /\p{Script=Arabic}/u.test(value);
const labelText = (value: string) => hasUrdu(value) ? <UrduPrintText text={value} /> : value;

export default async function LabelPage({ searchParams }: { searchParams: Promise<{ purchase?: string; barcode?: string; copies?: string; width?: string; height?: string; noPrice?: string }> }) {
  const session = await staffSession();
  if (!session) redirect("/sign-in");
  if (!may(session.staff.role, "inventory")) redirect("/");
  const params = await searchParams;
  const settings = (await printSettings(session.counter.id)).labels;
  const locationId = session.counter.locationId;
  const purchase = params.purchase ? await database.purchase.findFirst({
    where: { id: params.purchase, locationId }, include: { lines: true },
  }) : null;
  const width = printSize(params.width, settings.width);
  const height = printSize(params.height, settings.height);
  const barcodeFilter = { source: "OWN", OR: [{ rollId: null }, { roll: { locationId } }] };
  const sources = purchase ? await database.barcode.findMany({
    where: { ...barcodeFilter, OR: purchase.lines.map(({ variantId, rollId }) => ({ variantId, rollId })) },
    include: { variant: { include: { article: { include: { brand: true, category: true } } } }, roll: true },
  }) : params.barcode ? await database.barcode.findMany({
    where: { ...barcodeFilter, code: params.barcode },
    include: { variant: { include: { article: { include: { brand: true, category: true } } } }, roll: true },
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
      <Link href="/inventory"><Text>Back to inventory</Text></Link>
      <form className="operations-form">
        {purchase ? <input type="hidden" name="purchase" value={purchase.id} /> : <>
          <label><Text>POS barcode</Text><input name="barcode" defaultValue={params.barcode} required /></label>
          <label><Text>Copies</Text><input name="copies" type="number" defaultValue={params.copies ?? "1"} min="1" max="1000" /></label>
        </>}
        <label><Text>Width (mm)</Text><input name="width" type="number" defaultValue={width} min="20" max="150" /></label>
        <label><Text>Height (mm)</Text><input name="height" type="number" defaultValue={height} min="20" max="150" /></label>
        <label><input type="checkbox" name="noPrice" value="1" defaultChecked={params.noPrice === "1"} /> <Text>Hide price</Text></label>
        <button className="secondary"><Text>Preview labels</Text></button>
      </form>
      {may(session.staff.role, "printTemplates") && <details><summary><Text>Label template</Text></summary>
        <form action={savePrintSettings} className="operations-form">
          <input type="hidden" name="part" value="label" />
          <label><Text>Default width (mm)</Text><input name="width" type="number" min="20" max="150" defaultValue={settings.width} required /></label>
          <label><Text>Default height (mm)</Text><input name="height" type="number" min="20" max="150" defaultValue={settings.height} required /></label>
          <label><Text>Layout</Text><select name="layout" defaultValue={settings.stacked ? "stacked" : "compact"}><option value="stacked"><Text>Stacked</Text></option><option value="compact"><Text>Compact</Text></option></select></label>
          <label><input type="checkbox" name="brand" defaultChecked={settings.brand} /> <Text>Brand</Text></label>
          <label><input type="checkbox" name="design" defaultChecked={settings.design} /> <Text>Design and SKU</Text></label>
          <label><input type="checkbox" name="category" defaultChecked={settings.category} /> <Text>Piece type</Text></label>
          <label><input type="checkbox" name="price" defaultChecked={settings.price} /> <Text>Price</Text></label>
          <button className="secondary"><Text>Save label template</Text></button>
        </form>
      </details>}
      {valid ? <PrintButton /> : (params.barcode || params.purchase) && <p><Text>Check barcode, goods receipt or quantity. Print up to 1,000 labels per job.</Text></p>}
    </div>
    <div className="print-labels">{valid && labels.flatMap(({ source, count }) => Array.from({ length: count }, (_, index) => (
      <article className="print-label" key={`${source.code}-${index}`} style={{ width: `${width}mm`, minHeight: `${height}mm` }}>
        <div className={settings.stacked ? "label-details" : "label-details label-details-compact"}>
          {settings.brand && <strong>{labelText(source.variant.article.brand?.name ?? "Unique Collection")}</strong>}
          {settings.design && <span>{labelText(`${source.variant.article.designNumber} ${source.roll?.reference ?? source.variant.sku}`)}</span>}
          {settings.category && <span>{labelText(source.variant.article.category.name)}</span>}
          {settings.price && params.noPrice !== "1" && <span>{money(Number(source.variant.article.retailPricePaisa))}</span>}
        </div>
        <BarcodeImage value={source.code} />
        <span>{source.code}</span>
      </article>
    )))}</div>
  </CounterDetail>;
}
