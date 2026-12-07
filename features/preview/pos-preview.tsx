"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowDownUp, ArrowLeftRight, ArrowRight, Barcode, ChartNoAxesCombined, Check, ChevronDown, ChevronRight, CircleHelp, Clock3, CreditCard, LayoutGrid, Minus, Package, Pause, Plus, ReceiptText, ScanLine, Search, ShoppingBag, Store, Trash2, Wallet, X } from "lucide-react";
import { lineTotal, money, parseHundredths, quantityLabel } from "../checkout/model";
import { PreviewOperations } from "./operations";
import { initialReceipts, openingCart, sampleProducts, sampleTenders, type SampleLine, type SampleMovement, type SamplePayment, type SampleProduct, type SampleReceipt } from "./sample-data";

const navigation = [
  { name: "Checkout", icon: ShoppingBag }, { name: "Transactions", icon: ReceiptText },
  { name: "Returns", icon: ArrowLeftRight }, { name: "Inventory", icon: Package },
  { name: "Cash shift", icon: Wallet }, { name: "Reports", icon: ChartNoAxesCombined },
] as const;
type Screen = typeof navigation[number]["name"];
const categories = ["All products", ...new Set(sampleProducts.map((item) => item.category))];
const productBySku = new Map(sampleProducts.map((item) => [item.sku, item]));

function ProductImage({ product, className = "" }: { product: SampleProduct; className?: string }) {
  return <div aria-hidden="true" className={`pos-product-image ${className}`} style={{
    backgroundPosition: `${(product.photo % 3) * 50}% ${Math.floor(product.photo / 3) * 100}%`,
  }} />;
}

const blankTender = { method: sampleTenders[0], amount: "" };

export function PosPreview() {
  const [screen, setScreen] = useState<Screen>("Checkout");
  const [category, setCategory] = useState(categories[0]);
  const [search, setSearch] = useState("");
  const [cart, setCart] = useState<SampleLine[]>(openingCart);
  const [held, setHeld] = useState<{ lines: SampleLine[]; discount: string }[]>([]);
  const [showHeld, setShowHeld] = useState(false);
  const [stock, setStock] = useState(Object.fromEntries(sampleProducts.map((item) => [item.sku, item.stock])));
  const [receipts, setReceipts] = useState(initialReceipts);
  const [opening, setOpening] = useState<number | null>(2000000);
  const [shiftStart, setShiftStart] = useState(0);
  const [movements, setMovements] = useState<SampleMovement[]>([]);
  const [register, setRegister] = useState<{ expected: number; counted: number } | null>(null);
  const [message, setMessage] = useState("");
  const [modal, setModal] = useState<"measure" | "payment" | null>(null);
  const [fabric, setFabric] = useState<SampleProduct | null>(null);
  const [length, setLength] = useState("");
  const [discountText, setDiscountText] = useState("");
  const [payments, setPayments] = useState([blankTender]);
  const searchInput = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (modal && !dialog.current?.open) dialog.current?.showModal();
  }, [modal]);

  const normalized = search.trim().toLowerCase();
  const visible = sampleProducts.filter((item) =>
    (category === categories[0] || category === item.category) &&
    [item.name, item.sku, item.variant].some((value) => value.toLowerCase().includes(normalized)));
  const subtotal = cart.reduce((sum, item) => sum + lineTotal(productBySku.get(item.sku)!.price, item.quantity), 0);
  const discount = parseHundredths(discountText || "0");
  const validDiscount = discount !== null && discount <= subtotal;
  const total = validDiscount ? subtotal - discount : subtotal;
  const paid = payments.reduce((sum, payment) => sum + (parseHundredths(payment.amount) ?? 0), 0);
  const billNumber = `UC-${String(106 + receipts.length).padStart(4, "0")}`;

  function updateQuantity(product: SampleProduct, quantity: number) {
    if (quantity > stock[product.sku]) {
      setMessage(`Only ${quantityLabel(stock[product.sku], product.unit)} available for ${product.name}.`);
      return false;
    }
    setCart((previous) => quantity <= 0 ? previous.filter((item) => item.sku !== product.sku)
      : previous.some((item) => item.sku === product.sku)
        ? previous.map((item) => item.sku === product.sku ? { ...item, quantity } : item)
        : [...previous, { sku: product.sku, quantity }]);
    setMessage("");
    return true;
  }

  function selectProduct(product: SampleProduct) {
    const quantity = cart.find((line) => line.sku === product.sku)?.quantity ?? 0;
    if (product.unit === "METER") {
      setFabric(product);
      setLength(quantity ? String(quantity / 100) : "2.5");
      setModal("measure");
    } else updateQuantity(product, quantity + 100);
  }

  function navigate(next: Screen) {
    setScreen(next);
    setMessage("");
    setShowHeld(false);
  }

  function completePayment() {
    if (!validDiscount || paid !== total || payments.some((payment) => !parseHundredths(payment.amount))) return;
    if (opening === null || cart.some((line) => line.quantity > stock[line.sku])) {
      setMessage("Open a shift and check current stock before completing this bill.");
      dialog.current?.close();
      return;
    }
    const savedPayments: SamplePayment[] = payments.map(({ method, amount }) => ({ method, amount: parseHundredths(amount)! }));
    const sale: SampleReceipt = { id: billNumber, date: "This session", lines: cart, payments: savedPayments };
    setReceipts([sale, ...receipts]);
    setStock((previous) => {
      const updated = { ...previous };
      for (const item of cart) updated[item.sku] -= item.quantity;
      return updated;
    });
    setCart([]);
    setDiscountText("");
    setMessage(`Sample sale ${sale.id} completed. View it in Transactions.`);
    dialog.current?.close();
  }

  function refund(receipt: SampleReceipt) {
    setReceipts(receipts.map((item) => item.id === receipt.id ? { ...item, returned: true } : item));
    setStock((previous) => {
      const updated = { ...previous };
      for (const item of receipt.lines) updated[item.sku] += item.quantity;
      return updated;
    });
    setMessage(`Sample return posted for ${receipt.id}.`);
  }

  return <div className="pos-preview">
    <aside className="pos-side">
      <div className="pos-brand"><div className="pos-mark">U<span>C</span></div><div><strong>Unique Collection</strong><small>POINT OF SALE</small></div></div>
      <div className="pos-store"><div className="pos-store-icon"><Store size={17} /></div><div><strong>Main Store</strong><small>Counter 01</small></div></div>
      <div className="pos-nav-label">WORKSPACE</div>
      <nav aria-label="POS workspace">{navigation.map(({ name, icon: Icon }) => <button key={name} aria-current={screen === name ? "page" : undefined} onClick={() => navigate(name)}>
        <Icon size={18} strokeWidth={1.75} /><span>{name}</span>{screen === name && <ChevronRight className="pos-nav-arrow" size={14} />}
      </button>)}</nav>
      <div className="pos-side-footer"><div className="pos-avatar">AH</div><div><strong>Ali Hassan</strong><small>Sample cashier</small></div></div>
    </aside>
    <div className="pos-workspace">
      <header className="pos-top"><div><LayoutGrid size={17} /><span>Workspace</span><ChevronRight size={13} /><strong>{screen}</strong></div>
        <div className="pos-top-end"><span className="pos-preview-tag"><span /> Client preview</span><button type="button" className="pos-icon" aria-label="Preview help" onClick={() => setMessage("This preview uses sample data. Changes reset when you refresh.")}><CircleHelp size={19} /></button></div>
      </header>
      {message && <div role="status" className="pos-notice"><span>{message}</span><button aria-label="Dismiss notification" onClick={() => setMessage("")}><X size={16} /></button></div>}
      {screen === "Checkout" ? <div className="pos-grid">
        <main className="pos-catalogue">
          <section className="pos-hero"><div className="pos-hero-content"><div className="pos-eyebrow"><span /> COUNTER 01</div><h1>Checkout</h1><p>Scan products and build a bill.</p></div><div className="pos-hero-graphic" aria-hidden="true"><ScanLine size={64} strokeWidth={0.85} /></div></section>
          <form className="pos-search" onSubmit={(event) => {
            event.preventDefault();
            const match = sampleProducts.find((item) => item.sku.toLowerCase() === normalized) ?? (normalized && visible.length === 1 ? visible[0] : null);
            if (match) { selectProduct(match); setSearch(""); }
          }}><Search size={19} /><input ref={searchInput} aria-label="Search products" placeholder="Search by name, SKU or barcode" value={search} onChange={(event) => setSearch(event.target.value)} /><button type="button" onClick={() => searchInput.current?.focus()}><Barcode size={17} /> Scan</button></form>
          <div className="pos-filters" aria-label="Product categories">{categories.map((item) => <button key={item} aria-pressed={category === item} onClick={() => setCategory(item)}>{item === categories[0] && <LayoutGrid size={15} />}{item}</button>)}</div>
          <div className="pos-section-title"><h2>Product catalogue</h2><span>{visible.length} {visible.length === 1 ? "product" : "products"}</span></div>
          <div className="pos-products">{visible.map((product) => <article key={product.sku} className="pos-product">
            <ProductImage product={product} className="pos-card-photo" />
            <div className="pos-product-body"><div className="pos-sku">{product.sku}</div><h3>{product.name}</h3><div className="pos-variant">{product.variant}</div>
              <div className="pos-product-foot"><div><strong>{money(product.price)}</strong>{product.unit === "METER" && <small> / m</small>}</div>
                <button aria-label={`Add ${product.name}`} disabled={stock[product.sku] <= 0} onClick={() => selectProduct(product)}><Plus size={19} /></button></div>
            </div>
          </article>)}</div>
          {!visible.length && <p className="pos-empty">No matching products. Try another name or SKU.</p>}
        </main>
        <aside className="pos-bill" aria-label="Current bill">
          <div className="pos-bill-title"><div className="pos-bill-icon"><ReceiptText size={20} /></div><div><h2>Current bill</h2><span>{billNumber}</span></div><button aria-label="Clear bill" className="pos-icon" disabled={!cart.length} onClick={() => { setCart([]); setDiscountText(""); }}><Trash2 size={17} /></button></div>
          <div className="pos-bill-meta"><span><span className="pos-green-dot" /> {opening === null ? "Shift closed" : "Shift open"}</span><button onClick={() => setShowHeld(!showHeld)} aria-expanded={showHeld}><Clock3 size={14} /> Held bills <b>{held.length}</b> <ChevronDown size={13} /></button></div>
          {showHeld && <div className="pos-held">{held.length ? held.map((bill, index) => <button key={index} onClick={() => {
            if (cart.length) { setMessage("Hold or clear this bill before recalling another."); return; }
            setCart(bill.lines); setDiscountText(bill.discount); setHeld(held.filter((_, i) => i !== index)); setShowHeld(false);
          }}>Recall bill {index + 1} · {bill.lines.length} lines</button>) : <p>No held bills.</p>}</div>}
          <div className="pos-bill-items">
            {!cart.length && <div className="pos-bill-empty"><ShoppingBag size={30} /><strong>No items yet</strong><span>Scan or select a product to get started.</span></div>}
            {cart.map((line) => {
              const product = productBySku.get(line.sku)!;
              return <div className="pos-line" key={line.sku}>
                <ProductImage product={product} className="pos-thumb" />
                <div className="pos-line-data"><strong>{product.name}</strong><span>{product.variant}</span>
                  {product.unit === "METER" ? <button className="pos-length" onClick={() => selectProduct(product)}>{quantityLabel(line.quantity, product.unit)}</button>
                    : <div className="pos-stepper"><button aria-label={`Decrease ${product.name}`} onClick={() => updateQuantity(product, line.quantity - 100)}><Minus size={13} /></button><span>{line.quantity / 100}</span><button aria-label={`Increase ${product.name}`} onClick={() => updateQuantity(product, line.quantity + 100)}><Plus size={13} /></button></div>}
                </div><div className="pos-line-amount"><button aria-label={`Remove ${product.name}`} onClick={() => updateQuantity(product, 0)}><X size={14} /></button><strong>{money(lineTotal(product.price, line.quantity))}</strong></div>
              </div>;
            })}
          </div>
          <footer className="pos-totals"><div><span>Subtotal</span><strong>{money(subtotal)}</strong></div><label><span>Discount (Rs)</span><input inputMode="decimal" placeholder="0" value={discountText} onChange={(event) => setDiscountText(event.target.value)} /></label>
            {!validDiscount && <p>Enter a discount within the subtotal.</p>}
            <div className="pos-total"><span>Total amount</span><strong>{money(total)}</strong></div>
            <button className="pos-primary" disabled={!cart.length || !validDiscount || total <= 0 || opening === null} onClick={() => { setPayments([{ method: sampleTenders[0], amount: String(total / 100) }]); setModal("payment"); }}><CreditCard size={18} /> Take payment <ArrowRight size={18} /></button>
            <button className="pos-secondary" disabled={!cart.length} onClick={() => {
              setHeld([...held, { lines: cart, discount: discountText }]); setCart([]); setDiscountText(""); setMessage("Bill held. Recall it from Held bills.");
            }}><Pause size={16} /> Hold bill</button>
          </footer>
        </aside>
      </div> : <PreviewOperations screen={screen} receipts={receipts} stock={stock} opening={opening} movements={movements} register={register} shiftReceipts={receipts.slice(0, receipts.length - shiftStart)}
        onRefund={refund} onStock={(sku, quantity) => { setStock({ ...stock, [sku]: quantity }); setMessage("Sample stock updated."); }}
        onOpening={(amount) => { setOpening(amount); setShiftStart(receipts.length); setMovements([]); setMessage("Sample shift opened."); }}
        onMovement={(movement) => { setMovements([...movements, movement]); setMessage("Cash movement recorded."); }}
        onClose={(summary) => { setRegister(summary); setOpening(null); setMessage("Sample shift closed."); }} />}
    </div>
    <dialog className="pos-dialog" ref={dialog} onClose={() => setModal(null)}>
      {modal === "measure" && fabric && <form onSubmit={(event) => {
        event.preventDefault();
        const quantity = parseHundredths(length);
        if (quantity && updateQuantity(fabric, quantity)) dialog.current?.close();
      }}><div className="pos-dialog-head"><h2>Fabric length</h2><button className="pos-icon" type="button" aria-label="Close" onClick={() => dialog.current?.close()}><X size={19} /></button></div>
        <p>{fabric.name} · {quantityLabel(stock[fabric.sku], fabric.unit)} available</p>
        <label>Length (meters)<input type="number" min="0.01" max={stock[fabric.sku] / 100} step="0.01" required value={length} onChange={(event) => setLength(event.target.value)} /></label>
        <button className="pos-primary"><Check size={17} /> Confirm length</button>
      </form>}
      {modal === "payment" && <form onSubmit={(event) => { event.preventDefault(); completePayment(); }}>
        <div className="pos-dialog-head"><h2>Take payment</h2><button className="pos-icon" type="button" aria-label="Close" onClick={() => dialog.current?.close()}><X size={19} /></button></div>
        <p>Sample bill {billNumber} · <strong>{money(total)}</strong> due</p>
        {payments.map((payment, index) => <div className="pos-payment-row" key={index}>
          <label>Payment method<select value={payment.method} onChange={(event) => setPayments(payments.map((row, i) => i === index ? { ...row, method: event.target.value } : row))}>{sampleTenders.map((method) => <option key={method}>{method}</option>)}</select></label>
          <label>Amount (Rs)<input required inputMode="decimal" value={payment.amount} onChange={(event) => setPayments(payments.map((row, i) => i === index ? { ...row, amount: event.target.value } : row))} /></label>
          {payments.length > 1 && <button className="pos-icon" type="button" aria-label={`Remove payment ${index + 1}`} onClick={() => setPayments(payments.filter((_, i) => i !== index))}><X size={16} /></button>}
        </div>)}
        <button className="pos-secondary" type="button" disabled={payments.length >= sampleTenders.length} onClick={() => setPayments([...payments, { method: sampleTenders[payments.length], amount: String(Math.max(0, total - paid) / 100) }])}><ArrowDownUp size={16} /> Split payment</button>
        <div className="pos-due">{paid > total ? "Over by" : "Remaining"} <strong>{money(Math.abs(total - paid))}</strong></div>
        <button className="pos-primary" disabled={paid !== total || payments.some((payment) => !parseHundredths(payment.amount))}><Check size={17} /> Complete sample sale</button>
      </form>}
    </dialog>
  </div>;
}

