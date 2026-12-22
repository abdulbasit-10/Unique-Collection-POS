"use client";

import { CounterSidebar } from "../presentation/counter-sidebar";

import type { PromotionRule } from "./promotions";
import type { PrintAgent } from "../../public/offline-counter/print-client.js";
import { Text } from "../presentation/language";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PendingSales } from "./pending-sales";
import { SalePayment } from "./sale-payment";
import { useEffect, useRef, useState } from "react";
import { Barcode, ChevronRight, CircleHelp, Clock3, Grid2X2, Minus, Package, Plus, ReceiptText, ScanLine, Search, ShoppingBag, Wallet, Store, Trash2, X } from "lucide-react";
import { type Line, type Product, lineTotal, money, parseHundredths, quantityLabel } from "./model";

type HeldBill = { id: string; lines: Line[] };

export function Checkout({ products, location, tenders, cashier, controls, counterScope, counterName, shiftOpen, inventoryLink, exchangeCredit, autoPrint, salespeople, printAgent, promotions }: { shiftOpen: boolean; inventoryLink: boolean; products: Product[]; cashier?: string; counterScope: string; counterName?: string; controls?: React.ReactNode; location: string | null; tenders: { id: string; name: string }[]; exchangeCredit?: { code: string; balance: number }; autoPrint?: boolean; salespeople?: { id: string; displayName: string }[]; printAgent?: PrintAgent | null; promotions?: PromotionRule[] }) {
  const router = useRouter();
  const filters = ["All products", ...new Set(products.map((product) => product.category))];
  const catalogue = new Map(products.map((product) => [product.sku, product]));
  const [category, setCategory] = useState<(typeof filters)[number]>("All products");
  const [query, setQuery] = useState("");
  const [cart, setCart] = useState<Line[]>([]);
  const [held, setHeld] = useState<HeldBill[]>([]);
  const holdKey = `uc-pos-held/${counterScope}`;
  const [view, setView] = useState<"checkout" | "held">("checkout");
  const [fabric, setFabric] = useState<Product | null>(null);
  const [length, setLength] = useState("");
  const [notice, setNotice] = useState("");
  const [receipt, setReceipt] = useState<string>();
  const [online, setOnline] = useState<boolean | null>(null);
  const search = useRef<HTMLInputElement>(null);
  const fabricDialog = useRef<HTMLDialogElement>(null);

  function saleCompleted(receiptNumber: string, drawerFailed = false) {
    setCart([]);
    setNotice(drawerFailed ? "Cash drawer could not be confirmed." : "");
    setReceipt(receiptNumber);
    if (autoPrint) router.replace(`/receipts?receipt=${encodeURIComponent(receiptNumber)}&completed=1${drawerFailed ? "&drawer=unavailable" : ""}`);
    else if (exchangeCredit) router.replace("/");
    else router.refresh();
  }

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  useEffect(() => {
    if (fabric && !fabricDialog.current?.open) fabricDialog.current?.showModal();
  }, [fabric]);

  const total = cart.reduce((sum, line) => sum + lineTotal(catalogue.get(line.sku)?.pricePaisa ?? 0, line.quantity), 0);
  const normalizedQuery = query.trim().toLowerCase();
  const visible = products.filter((product) =>
    (category === "All products" || category === product.category) &&
    [product.sku, product.brand, product.name, product.detail, product.designNumber, ...product.barcodes].some((field) => field.toLowerCase().includes(normalizedQuery))
  );

  function remaining(product: Product) {
    return product.stockHundredths;
  }

  function setQuantity(product: Product, quantity: number) {
    if (quantity > remaining(product)) {
      setNotice(`Only ${quantityLabel(remaining(product), product.unit)} available for ${product.name}.`);
      return false;
    }
    setNotice("");
    setCart((current) => {
      if (quantity <= 0) return current.filter((line) => line.sku !== product.sku);
      if (current.some((line) => line.sku === product.sku)) {
        return current.map((line) => line.sku === product.sku ? { ...line, quantity } : line);
      }
      return [...current, { sku: product.sku, quantity }];
    });
    return true;
  }

  function select(product: Product) {
    const quantity = cart.find((line) => line.sku === product.sku)?.quantity ?? 0;
    if (product.unit === "METER") {
      setFabric(product);
      setLength(quantity ? String(quantity / 100) : "");
      return;
    }
    setQuantity(product, quantity + 100);
  }

  useEffect(() => {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(holdKey) ?? "[]");
      setHeld(Array.isArray(stored) ? stored.filter((bill): bill is HeldBill =>
        bill && typeof bill.id === "string" && Array.isArray(bill.lines) &&
        bill.lines.every((line: Line) => line && typeof line.sku === "string" && Number.isSafeInteger(line.quantity) && line.quantity > 0)
      ) : []);
    } catch {
      setHeld([]);
    }
  }, [holdKey]);

  function saveHeld(next: HeldBill[]) {
    try {
      localStorage.setItem(holdKey, JSON.stringify(next));
      setHeld(next);
      return true;
    } catch {
      setNotice("Unable to save the held bill on this device.");
      return false;
    }
  }

  function holdBill() {
    if (!cart.length) return;
    if (!saveHeld([...held, { id: crypto.randomUUID(), lines: cart }])) return;
    setCart([]);
    setNotice("Bill held. Recall it from Held bills.");
  }

  function recall(bill: HeldBill) {
    if (cart.length) {
      setNotice("Hold or complete the current bill before recalling another.");
      return;
    }
    if (bill.lines.some((line) => line.quantity > (catalogue.get(line.sku)?.stockHundredths ?? 0))) {
      setNotice("Stock changed since this bill was held.");
    } else {
      setNotice("");
    }
    if (!saveHeld(held.filter(({ id }) => id !== bill.id))) return;
    setCart(bill.lines);
    setView("checkout");
  }

  return (
    <div className="shell checkout-shell">
      <CounterSidebar
        brand={<div className="brand"><span className="monogram">UC</span><div>Unique Collection<small><Text>Point of sale</Text></small></div></div>}
        store={<div className="store"><Store size={18} /><div>{location ?? "Store setup pending"}<small>{counterName ?? "Local counter"}</small></div></div>}
      >
        <nav aria-label="Counter navigation">
          <button className={view === "checkout" ? "active" : ""} aria-current={view === "checkout" ? "page" : undefined} onClick={() => setView("checkout")}><Grid2X2 size={18} /> <Text>Checkout</Text></button>
          <button className={view === "held" ? "active" : ""} aria-current={view === "held" ? "page" : undefined} onClick={() => setView("held")}><Clock3 size={18} /> <Text>Held bills</Text> <span>{held.length}</span></button>
        </nav>
        {controls && <div className="counter-controls">{controls}</div>}
      </CounterSidebar>
      <main>
        <header className="topbar"><div><Text>Counter</Text> <ChevronRight size={15} /> <strong>{view === "checkout" ? "Checkout" : "Held bills"}</strong></div><div><span className="checkout-cashier">{cashier ?? "Local counter"}</span>{online !== null && <span className="network"><i data-online={online} />{online ? "Online" : "Offline"}</span>}</div></header>
        <div className="workspace">
          <section className="catalogue">
            <div className="heading checkout-hero"><div><span className="checkout-counter-name">{counterName ?? location ?? "Retail counter"}</span><h1><Text>{view === "checkout" ? "New sale" : "Held bills"}</Text></h1><p><Text>{view === "checkout" ? "Scan an item or find it in the catalogue." : "Recall a bill to continue checkout."}</Text></p></div><div className="checkout-hero-art" aria-hidden="true"><ScanLine size={57} strokeWidth={1.1} /></div></div>
            <PendingSales scope={counterScope} onRecovered={(receipt) => { setReceipt(receipt); setNotice("Payment confirmed."); router.refresh(); }} />
            {exchangeCredit && <p className="notice"><Text>Exchange credit available</Text> {money(exchangeCredit.balance)}. Add replacement items and take payment.</p>}
            {notice && <p role="status" className="notice">{notice}</p>}
            {receipt && <div className="checkout-receipt"><ReceiptText size={19} /><span><strong><Text>Sale recorded</Text></strong><small>{receipt}</small></span>{controls && <Link className="secondary" href={`/receipts?receipt=${encodeURIComponent(receipt)}`}><Text>View receipt</Text></Link>}<button type="button" className="icon" aria-label="Dismiss sale confirmation" onClick={() => setReceipt(undefined)}><X size={16} /></button></div>}
            {view === "checkout" && <>
              <form className="search" onSubmit={(event) => {
                event.preventDefault();
                const exact = products.find((product) => [product.sku, ...product.barcodes].some((code) => code.toLowerCase() === normalizedQuery));
                const match = exact ?? (visible.length === 1 ? visible[0] : undefined);
                if (match) { select(match); setQuery(""); }
              }}><Search size={20} /><input ref={search} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search by name, SKU or barcode" aria-label="Search catalogue" /><button type="button" title="Focus barcode input" aria-label="Focus barcode input" onClick={() => search.current?.focus()}><Barcode size={19} /><span><Text>Scan</Text></span></button></form>
              <div className="filters" aria-label="Product categories">{filters.map((filter) => <button key={filter} className={category === filter ? "selected" : ""} aria-pressed={category === filter} onClick={() => setCategory(filter)}>{filter}</button>)}</div>
              <div className="catalogue-label"><h2><Text>Catalogue</Text></h2><span>{visible.length} products</span></div>
              <div className="products">{visible.map((product) => <button className="product" key={product.sku} onClick={() => select(product)} disabled={remaining(product) === 0}>
                <div className={`swatch ${product.color}`}><span>{product.category}</span>{product.imageUrl ? <img src={product.imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <Package size={30} strokeWidth={1.2} aria-hidden="true" />}</div>
                <div className="product-body"><small>{product.brand}</small><strong>{product.name}</strong><span>{product.detail}</span><div className="sku">{product.sku}</div><div className="product-bottom"><b>{money(product.pricePaisa)}{product.unit === "METER" && <small> / m</small>}</b><span className="add"><Plus size={18} /></span></div><small>{quantityLabel(remaining(product), product.unit)} available</small></div>
              </button>)}</div>
              {!visible.length && <div className="checkout-empty"><Package size={25} strokeWidth={1.55} /><strong>{products.length ? "No matching products" : "Your catalogue is empty"}</strong><p>{products.length ? "Try another search or choose a different category." : "Add products and receive stock to start selling."}</p>{!products.length && inventoryLink && <Link className="secondary" href="/inventory"><Text>Open inventory</Text></Link>}</div>}
            </>}
            {view === "held" && (held.length ? held.map((bill, index) => <div className="record" key={bill.id}><div><strong><Text>Held bill</Text> {index + 1}</strong><small>{bill.lines.length} <Text>product lines</Text></small></div><button className="secondary" onClick={() => recall(bill)}><Text>Recall bill</Text></button></div>) : <p className="empty-list"><Text>No held bills.</Text></p>)}
          </section>
          <aside className="bill" id="current-bill" aria-label="Current bill" tabIndex={-1}>
            <header><span className="checkout-bill-icon"><ReceiptText size={20} /></span><div><h2><Text>Current bill</Text></h2><p>{cart.length} {cart.length === 1 ? "line" : "lines"}</p></div><button className="icon" aria-label="Clear current bill" disabled={!cart.length} onClick={() => { setCart([]); setNotice(""); }}><Trash2 size={18} /></button></header>
            <div className="checkout-shift" data-open={shiftOpen}><span><Wallet size={15} /> <Text>{shiftOpen ? "Shift open" : "Shift closed"}</Text></span>{!shiftOpen && controls && <Link href="/shift"><Text>Open cash shift</Text></Link>}</div>
            <div className="bill-lines">{cart.length === 0 && <div className="empty-cart"><span><ShoppingBag size={26} /></span><strong><Text>Your bill is empty</Text></strong><p><Text>Scan a barcode or select a product.</Text></p></div>}
              {cart.map((line) => {
                const product = catalogue.get(line.sku);
                if (!product) return <div key={line.sku} className="bill-line"><span>{line.sku} is unavailable</span><button className="icon" aria-label="Remove unavailable item" onClick={() => setCart(cart.filter((item) => item.sku !== line.sku))}><X size={16} /></button></div>;
                return <div key={line.sku} className="bill-line"><div><strong>{product.name}</strong><small>{product.detail}</small></div><button className="icon" aria-label={`Remove ${product.name}`} onClick={() => setQuantity(product, 0)}><X size={16} /></button><div className="quantity">{product.unit === "METER" ? <button onClick={() => select(product)}>{quantityLabel(line.quantity, product.unit)}</button> : <><button aria-label={`Decrease ${product.name} quantity`} onClick={() => setQuantity(product, line.quantity - 100)}><Minus size={14} /></button><span>{line.quantity / 100}</span><button aria-label={`Increase ${product.name} quantity`} onClick={() => setQuantity(product, line.quantity + 100)}><Plus size={14} /></button></>}</div><b>{money(lineTotal(product.pricePaisa, line.quantity))}</b></div>;
              })}
            </div>
            <footer><div className="total"><span><Text>Subtotal</Text></span><strong>{money(total)}</strong></div><SalePayment promotions={promotions} printAgent={printAgent} salespeople={salespeople} scope={counterScope} exchangeCredit={exchangeCredit} items={cart.flatMap((line) => { const product = catalogue.get(line.sku); return product ? [{ variantId: product.variantId, rollId: product.rollId, quantity: line.quantity, name: product.name, pricePaisa: product.pricePaisa, taxBasisPoints: product.taxBasisPoints, promotionTarget: product.promotionTarget }] : []; })} tenders={cart.every((line) => catalogue.has(line.sku)) ? tenders : []} onSaved={saleCompleted} /><button className="secondary hold" disabled={!cart.length} onClick={holdBill}><Clock3 size={17} /> <Text>Hold bill</Text></button>{!tenders.length && <p className="demo-note"><CircleHelp size={15} /> <Text>Configure a local cashier and active payment methods.</Text></p>}</footer>
          </aside>
        </div>
        {cart.length > 0 && <div className="mobile-bill-bar no-print">
          <a href="#current-bill" className="primary">
            <ShoppingBag size={18} aria-hidden="true" />
            <span><Text>View bill</Text> <span className="mobile-bill-count">{cart.length}</span></span>
            <strong>{money(total)}</strong>
          </a>
        </div>}
      </main>
      <dialog ref={fabricDialog} onClose={() => setFabric(null)}>{fabric && <form onSubmit={(event) => {
        event.preventDefault();
        const quantity = parseHundredths(length);
        if (quantity && setQuantity(fabric, quantity)) fabricDialog.current?.close();
      }}><div className="dialog-title"><h2><Text>Fabric length</Text></h2><button type="button" className="icon" aria-label="Close" onClick={() => fabricDialog.current?.close()}><X size={20} /></button></div><p>{fabric.name} · {quantityLabel(remaining(fabric), fabric.unit)} available</p><label><Text>Meters</Text><input required type="number" min="0.01" max={remaining(fabric) / 100} step="0.01" value={length} onChange={(event) => setLength(event.target.value)} /></label><button className="primary"><Text>Save length</Text></button></form>}</dialog>
    </div>
  );
}
