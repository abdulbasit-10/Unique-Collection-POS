import { Text } from "../../features/presentation/language";
import { may } from "../../features/access/permissions";
import { CounterDetail } from "../../features/presentation/counter-detail";
import Link from "next/link";
import { redirect } from "next/navigation";
import { database } from "../../prisma/client";
import { staffSession } from "../../features/access/session";
import { updateInventory } from "../../features/inventory/actions";
import { InventoryForm } from "../../features/inventory/form";
import { ReceivingGrid } from "../../features/inventory/receiving-grid";
import { loadCatalogue } from "../../features/checkout/catalogue";
import { quantityLabel } from "../../features/checkout/model";

export default async function InventoryPage({ searchParams }: { searchParams: Promise<{ order?: string }> }) {
  const session = await staffSession();
  if (!session) redirect("/sign-in");
  if (!may(session.staff.role, "inventory")) redirect("/");
  const owner = session.staff.role === "OWNER";
  const { order } = await searchParams;
  const receivingOrder = typeof order === "string" && order.length <= 100 ? await database.purchaseOrder.findFirst({
    where: { id: order, locationId: session.counter.locationId }, include: { supplier: true, lines: { select: { sku: true } } },
  }) : null;
  const [categories, brands, collections, catalogue, purchases, articles, receivingVariants] = await Promise.all([
    database.category.findMany({ orderBy: { name: "asc" } }),
    database.brand.findMany({ orderBy: { name: "asc" } }),
    database.collection.findMany({ orderBy: [{ year: "desc" }, { name: "asc" }] }),
    loadCatalogue(session.counter.locationId),
    database.purchase.findMany({
      where: { locationId: session.counter.locationId },
      include: { supplier: true, lines: true, _count: { select: { lines: true } } },
      orderBy: { createdAt: "desc" }, take: 25,
    }),
    database.article.findMany({ select: { id: true, name: true, designNumber: true }, orderBy: { name: "asc" } }),
    database.variant.findMany({ where: { active: true }, orderBy: { sku: "asc" }, select: { sku: true, article: { select: { name: true, category: { select: { unit: true } } } } } }),
  ]);
  return <CounterDetail session={session} section="/inventory" description="Manage products, receive supplier stock and reconcile quantities.">
    <nav className="detail-actions no-print" aria-label="Inventory shortcuts"><a className="secondary" href="#stock-on-hand"><Text>Stock on hand</Text></a><a className="secondary" href="#receive-stock"><Text>Receive stock</Text></a><Link className="secondary" href="/inventory/labels"><Text>Barcode labels</Text></Link><Link className="secondary" href="/inventory/counts"><Text>Stock counts</Text></Link><Link className="secondary" href="/inventory/reconciliation"><Text>Offline reconciliation</Text></Link></nav>
    <div className="detail-actions"><Link className="secondary" href="/inventory/procurement"><Text>Purchase orders and suppliers</Text></Link>
      <Link className="secondary" href="/inventory/layaway">Bayana / layaway</Link>
      {owner && <><Link className="secondary" href="/inventory/promotions"><Text>Promotions</Text></Link>
        <Link className="secondary" href="/inventory/website-stock"><Text>Website stock buffer</Text></Link></>}
    </div>
    <div className="operations-grid">
      {owner && <>
        <InventoryForm action={updateInventory.bind(null, "category")} title="Category" submit="Create category">
          <label><Text>Name</Text><input name="name" required /></label>
          <label><Text>Unit</Text><select name="unit"><option value="PIECE"><Text>Pieces</Text></option><option value="METER"><Text>Meters</Text></option></select></label>
          <label><Text>Variant attributes</Text><input name="attributes" placeholder="size,colour" /></label>
        </InventoryForm>
        <InventoryForm action={updateInventory.bind(null, "brand")} title="Brand" submit="Create brand">
          <label><Text>Name</Text><input name="name" required /></label>
        </InventoryForm>
        <InventoryForm action={updateInventory.bind(null, "collection")} title="Collection" submit="Create collection">
          <label><Text>Name</Text><input name="name" required /></label>
          <label><Text>Season</Text><input name="season" required /></label>
          <label><Text>Year</Text><input name="year" type="number" min="1900" max="2200" required /></label>
        </InventoryForm>
        <InventoryForm action={updateInventory.bind(null, "article")} title="Article and initial variant" submit="Create article">
          <label><Text>Name</Text><input name="name" required /></label>
          <label><Text>Design number</Text><input name="design number" required /></label>
          <label><Text>Image links (one HTTPS URL per line)</Text><textarea name="image URLs" maxLength={8000} /></label>
          <label><Text>SKU</Text><input name="SKU" required /></label>
          <label><Text>Category</Text><select name="category" required><option value=""><Text>Select category</Text></option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
          <label><Text>Brand</Text><select name="brand"><option value=""><Text>Unbranded</Text></option>{brands.map((brand) => <option key={brand.id} value={brand.id}>{brand.name}</option>)}</select></label>
          <label><Text>Collection</Text><select name="collection"><option value=""><Text>No collection</Text></option>{collections.map((collection) => <option key={collection.id} value={collection.id}>{collection.name} {collection.year}</option>)}</select></label>
          <label><Text>Attributes</Text><input name="attributes" placeholder="size=Medium,colour=Blue" /></label>
          <label><Text>Brand barcode (pieces)</Text><input name="brand barcode" /></label>
          <label><Text>Retail price (PKR)</Text><input name="retail price" inputMode="decimal" required /></label>
          <label><Text>Unit cost (PKR)</Text><input name="cost price" inputMode="decimal" required /></label>
          <label><Text>Tax rate (%)</Text><input name="tax rate" inputMode="decimal" defaultValue="0" /></label><label><Text>PCT code</Text><input name="PCT code" maxLength={30} /></label>
          <label><Text>Reorder level</Text><input name="reorder level" inputMode="decimal" defaultValue="0" required /></label>
        </InventoryForm>
        <InventoryForm action={updateInventory.bind(null, "article images")} title="Update article images" submit="Save image links">
          <label><Text>Article</Text><select name="article" required><option value=""><Text>Select article</Text></option>{articles.map((article) => <option key={article.id} value={article.id}>{article.designNumber} · {article.name}</option>)}</select></label>
          <label><Text>Replacement image links (one HTTPS URL per line)</Text><textarea name="image URLs" maxLength={8000} /></label>
        </InventoryForm>
        <InventoryForm action={updateInventory.bind(null, "variant")} title="Add article variant" submit="Create variant">
          <label><Text>Article</Text><select name="article" required><option value=""><Text>Select article</Text></option>{articles.map((article) => <option key={article.id} value={article.id}>{article.designNumber} · {article.name}</option>)}</select></label>
          <label><Text>SKU</Text><input name="SKU" required /></label>
          <label><Text>Attributes</Text><input name="attributes" placeholder="size=Medium,colour=Blue" /></label>
          <label><Text>Brand barcode (pieces)</Text><input name="brand barcode" /></label>
        </InventoryForm>
        {categories.map((category) => <InventoryForm key={category.id} action={updateInventory.bind(null, "category edit")} title={`Edit ${category.name}`} submit="Save category">
          <input type="hidden" name="category" value={category.id} />
          <label><Text>Name</Text><input name="name" defaultValue={category.name} required /></label>
          <label><Text>Unit</Text><select name="unit" defaultValue={category.unit}><option value="PIECE"><Text>Pieces</Text></option><option value="METER"><Text>Meters</Text></option></select></label>
          <label><Text>Variant attributes</Text><input name="attributes" defaultValue={category.attributeKeys.join(",")} /></label>
          <label><Text>Return window (days)</Text><input name="return days" type="number" min="0" max="365" defaultValue={category.returnDays} required /></label>
          <label><input type="checkbox" name="refunds allowed" defaultChecked={category.refundsAllowed} /> <Text>Refunds allowed</Text></label>
        </InventoryForm>)}
        <InventoryForm action={updateInventory.bind(null, "tender")} title="Payment method" submit="Create payment method">
          <label><Text>Name</Text><input name="name" required /></label>
        </InventoryForm>
      </>}
      <InventoryForm action={updateInventory.bind(null, "receive")} title="Receive stock" submit="Post goods receipt" id="receive-stock">
        <input type="hidden" name="purchase order" value={receivingOrder?.id ?? ""} />
        {receivingOrder && <p>{receivingOrder.reference} · {receivingOrder.supplier.name}</p>}
        <label><Text>Supplier</Text><input name="supplier" required defaultValue={receivingOrder?.supplier.name} readOnly={Boolean(receivingOrder)} /></label>
        <label><Text>Invoice reference</Text><input name="invoice reference" required /></label>
        <label><Text>Supplier invoice date</Text><input type="date" name="invoice date" required /></label>
        <ReceivingGrid variants={receivingVariants.filter(({ sku }) => !receivingOrder || receivingOrder.lines.some((line) => line.sku === sku))
          .map(({ sku, article }) => ({ sku, name: article.name, unit: article.category.unit }))} />
      </InventoryForm>
      <InventoryForm action={updateInventory.bind(null, "purchase return")} title="Return to supplier" submit="Post supplier return">
        <label><Text>Received line</Text><select name="purchase line" required><option value=""><Text>Select line</Text></option>{purchases.flatMap((purchase) => purchase.lines.map((line) => <option key={line.id} value={line.id}>{purchase.reference}{purchase.invoiceDate && ` · ${purchase.invoiceDate.toISOString().slice(0, 10)}`} · {purchase.supplier.name} · {line.quantity.toFixed()} received · {line.variantId}</option>))}</select></label>
        <label><Text>Quantity</Text><input name="quantity" inputMode="decimal" required /></label>
        <label><Text>Reason</Text><input name="reason" required /></label>
      </InventoryForm>
      <InventoryForm action={updateInventory.bind(null, "remnant")} title="Convert fabric remnant" submit="Convert to cut piece">
        <label><Text>Fabric SKU</Text><input name="fabric SKU" required /></label>
        <label><Text>Roll reference</Text><input name="roll reference" required /></label>
        <label><Text>Cut-piece SKU (priced per piece)</Text><input name="cut piece SKU" required /></label>
        <label><Text>Remnant length (meters)</Text><input name="meters" inputMode="decimal" required /></label>
        <label><Text>Reason</Text><input name="reason" required /></label>
      </InventoryForm>
      <InventoryForm action={updateInventory.bind(null, "count")} title="Stock correction" submit="Post correction">
        <label><Text>SKU</Text><input name="SKU" required /></label>
        <label><Text>Roll reference (fabric only)</Text><input name="roll reference" /></label>
        <label><Text>Expected quantity</Text><input name="expected quantity" inputMode="decimal" required /></label>
        <label><Text>Counted quantity</Text><input name="counted quantity" inputMode="decimal" required /></label>
        <label><Text>Reason</Text><input name="reason" required /></label>
      </InventoryForm>
    </div>
    <section id="stock-on-hand" className="operations-card"><h2><Text>Sellable stock</Text></h2>
      <table><thead><tr><th><Text>Item</Text></th><th><Text>SKU</Text></th><th><Text>Barcode</Text></th><th><Text>Stock</Text></th></tr></thead><tbody>
        {catalogue.products.map((product) => <tr key={`${product.variantId}/${product.rollId ?? ""}`}><td>{product.name}</td><td>{product.sku}</td><td>{product.barcodes.join(", ")}</td><td>{quantityLabel(product.stockHundredths, product.unit)}</td></tr>)}
      </tbody></table>
      {!catalogue.products.length && <p><Text>No stock items yet.</Text></p>}
    </section>
    <section className="operations-card"><h2><Text>Recent goods receipts</Text></h2>
      {purchases.map((purchase) => <p key={purchase.id}>{purchase.reference}{purchase.invoiceDate && ` · ${purchase.invoiceDate.toISOString().slice(0, 10)}`} · {purchase.supplier.name} · {purchase._count.lines} lines · <Link href={`/inventory/labels?purchase=${encodeURIComponent(purchase.id)}`}><Text>Print labels</Text></Link></p>)}
      {!purchases.length && <p><Text>No posted receipts.</Text></p>}
    </section>
  </CounterDetail>;
}
