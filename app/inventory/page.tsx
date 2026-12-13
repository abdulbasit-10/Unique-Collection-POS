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

export default async function InventoryPage() {
  const session = await staffSession();
  if (!session) redirect("/sign-in");
  if (session.staff.role === "CASHIER") redirect("/");
  const owner = session.staff.role === "OWNER";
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
    <nav className="detail-actions no-print" aria-label="Inventory shortcuts"><a className="secondary" href="#stock-on-hand">Stock on hand</a><a className="secondary" href="#receive-stock">Receive stock</a><Link className="secondary" href="/inventory/labels">Barcode labels</Link><Link className="secondary" href="/inventory/counts">Stock counts</Link></nav>
    <div className="operations-grid">
      {owner && <>
        <InventoryForm action={updateInventory.bind(null, "category")} title="Category" submit="Create category">
          <label>Name<input name="name" required /></label>
          <label>Unit<select name="unit"><option value="PIECE">Pieces</option><option value="METER">Meters</option></select></label>
          <label>Variant attributes<input name="attributes" placeholder="size,colour" /></label>
        </InventoryForm>
        <InventoryForm action={updateInventory.bind(null, "brand")} title="Brand" submit="Create brand">
          <label>Name<input name="name" required /></label>
        </InventoryForm>
        <InventoryForm action={updateInventory.bind(null, "collection")} title="Collection" submit="Create collection">
          <label>Name<input name="name" required /></label>
          <label>Season<input name="season" required /></label>
          <label>Year<input name="year" type="number" min="1900" max="2200" required /></label>
        </InventoryForm>
        <InventoryForm action={updateInventory.bind(null, "article")} title="Article and initial variant" submit="Create article">
          <label>Name<input name="name" required /></label>
          <label>Design number<input name="design number" required /></label>
          <label>SKU<input name="SKU" required /></label>
          <label>Category<select name="category" required><option value="">Select category</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
          <label>Brand<select name="brand"><option value="">Unbranded</option>{brands.map((brand) => <option key={brand.id} value={brand.id}>{brand.name}</option>)}</select></label>
          <label>Collection<select name="collection"><option value="">No collection</option>{collections.map((collection) => <option key={collection.id} value={collection.id}>{collection.name} {collection.year}</option>)}</select></label>
          <label>Attributes<input name="attributes" placeholder="size=Medium,colour=Blue" /></label>
          <label>Brand barcode (pieces)<input name="brand barcode" /></label>
          <label>Retail price (PKR)<input name="retail price" inputMode="decimal" required /></label>
          <label>Unit cost (PKR)<input name="cost price" inputMode="decimal" required /></label>
          <label>Tax rate (%)<input name="tax rate" inputMode="decimal" defaultValue="0" /></label><label>PCT code<input name="PCT code" maxLength={30} /></label>
          <label>Reorder level<input name="reorder level" inputMode="decimal" defaultValue="0" required /></label>
        </InventoryForm>
        <InventoryForm action={updateInventory.bind(null, "variant")} title="Add article variant" submit="Create variant">
          <label>Article<select name="article" required><option value="">Select article</option>{articles.map((article) => <option key={article.id} value={article.id}>{article.designNumber} · {article.name}</option>)}</select></label>
          <label>SKU<input name="SKU" required /></label>
          <label>Attributes<input name="attributes" placeholder="size=Medium,colour=Blue" /></label>
          <label>Brand barcode (pieces)<input name="brand barcode" /></label>
        </InventoryForm>
        {categories.map((category) => <InventoryForm key={category.id} action={updateInventory.bind(null, "category edit")} title={`Edit ${category.name}`} submit="Save category">
          <input type="hidden" name="category" value={category.id} />
          <label>Name<input name="name" defaultValue={category.name} required /></label>
          <label>Unit<select name="unit" defaultValue={category.unit}><option value="PIECE">Pieces</option><option value="METER">Meters</option></select></label>
          <label>Variant attributes<input name="attributes" defaultValue={category.attributeKeys.join(",")} /></label>
          <label>Return window (days)<input name="return days" type="number" min="0" max="365" defaultValue={category.returnDays} required /></label>
          <label><input type="checkbox" name="refunds allowed" defaultChecked={category.refundsAllowed} /> Refunds allowed</label>
        </InventoryForm>)}
        <InventoryForm action={updateInventory.bind(null, "tender")} title="Payment method" submit="Create payment method">
          <label>Name<input name="name" required /></label>
        </InventoryForm>
      </>}
      <InventoryForm action={updateInventory.bind(null, "receive")} title="Receive stock" submit="Post goods receipt" id="receive-stock">
        <label>Supplier<input name="supplier" required /></label>
        <label>Invoice reference<input name="invoice reference" required /></label>
        <label>Supplier invoice date<input type="date" name="invoice date" required /></label>
        <ReceivingGrid variants={receivingVariants.map(({ sku, article }) => ({ sku, name: article.name, unit: article.category.unit }))} />
      </InventoryForm>
      <InventoryForm action={updateInventory.bind(null, "purchase return")} title="Return to supplier" submit="Post supplier return">
        <label>Received line<select name="purchase line" required><option value="">Select line</option>{purchases.flatMap((purchase) => purchase.lines.map((line) => <option key={line.id} value={line.id}>{purchase.reference}{purchase.invoiceDate && ` · ${purchase.invoiceDate.toISOString().slice(0, 10)}`} · {purchase.supplier.name} · {line.quantity.toFixed()} received · {line.variantId}</option>))}</select></label>
        <label>Quantity<input name="quantity" inputMode="decimal" required /></label>
        <label>Reason<input name="reason" required /></label>
      </InventoryForm>
      <InventoryForm action={updateInventory.bind(null, "remnant")} title="Convert fabric remnant" submit="Convert to cut piece">
        <label>Fabric SKU<input name="fabric SKU" required /></label>
        <label>Roll reference<input name="roll reference" required /></label>
        <label>Cut-piece SKU (priced per piece)<input name="cut piece SKU" required /></label>
        <label>Remnant length (meters)<input name="meters" inputMode="decimal" required /></label>
        <label>Reason<input name="reason" required /></label>
      </InventoryForm>
      <InventoryForm action={updateInventory.bind(null, "count")} title="Stock correction" submit="Post correction">
        <label>SKU<input name="SKU" required /></label>
        <label>Roll reference (fabric only)<input name="roll reference" /></label>
        <label>Expected quantity<input name="expected quantity" inputMode="decimal" required /></label>
        <label>Counted quantity<input name="counted quantity" inputMode="decimal" required /></label>
        <label>Reason<input name="reason" required /></label>
      </InventoryForm>
    </div>
    <section id="stock-on-hand" className="operations-card"><h2>Sellable stock</h2>
      <table><thead><tr><th>Item</th><th>SKU</th><th>Barcode</th><th>Stock</th></tr></thead><tbody>
        {catalogue.products.map((product) => <tr key={`${product.variantId}/${product.rollId ?? ""}`}><td>{product.name}</td><td>{product.sku}</td><td>{product.barcodes.join(", ")}</td><td>{quantityLabel(product.stockHundredths, product.unit)}</td></tr>)}
      </tbody></table>
      {!catalogue.products.length && <p>No stock items yet.</p>}
    </section>
    <section className="operations-card"><h2>Recent goods receipts</h2>
      {purchases.map((purchase) => <p key={purchase.id}>{purchase.reference}{purchase.invoiceDate && ` · ${purchase.invoiceDate.toISOString().slice(0, 10)}`} · {purchase.supplier.name} · {purchase._count.lines} lines · <Link href={`/inventory/labels?purchase=${encodeURIComponent(purchase.id)}`}>Print labels</Link></p>)}
      {!purchases.length && <p>No posted receipts.</p>}
    </section>
  </CounterDetail>;
}
