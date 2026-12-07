"use client";

import { useState } from "react";
import { ArrowDownToLine, ChartNoAxesCombined, CircleCheck, ClipboardList, Package, Printer, ReceiptText, Search, Wallet } from "lucide-react";
import { money, parseHundredths, quantityLabel } from "../checkout/model";
import { BarcodeImage } from "../printing/print";
import { sampleProducts, type SampleMovement, type SampleReceipt } from "./sample-data";

type Operation = "Transactions" | "Returns" | "Inventory" | "Cash shift" | "Reports";
type Register = { expected: number; counted: number };
const definitions: Record<Operation, string> = {
  Transactions: "Find a receipt and review its items and payments.",
  Returns: "Look up a sample receipt and return its items to stock.",
  Inventory: "Check stock levels, receive deliveries and print a sample label.",
  "Cash shift": "Manage the opening float, record cash movements and close the shift.",
  Reports: "Review sales, refunds and tender totals from the preview.",
};
const valueOf = (receipt: SampleReceipt) => receipt.payments.reduce((sum, payment) => sum + payment.amount, 0);

function Transactions({ receipts, returns, onRefund }: { receipts: SampleReceipt[]; returns: boolean; onRefund: (receipt: SampleReceipt) => void }) {
  const [query, setQuery] = useState("");
  const [selectedId, setSelected] = useState<string>();
  const filtered = receipts.filter((receipt) => receipt.id.toLowerCase().includes(query.toLowerCase().trim()));
  const selected = receipts.find((receipt) => receipt.id === selectedId);
  return <div className="pos-ops-columns">
    <section className="pos-panel"><h2>{returns ? "Find original receipt" : "Receipt history"}</h2>
      <label className="pos-search pos-ops-search"><Search size={18} /><input aria-label="Search receipt number" value={query} placeholder="Enter receipt number" onChange={(event) => setQuery(event.target.value)} /></label>
      {filtered.map((receipt) => <button aria-pressed={selectedId === receipt.id} className="pos-list-row" key={receipt.id} onClick={() => setSelected(receipt.id)}>
        <div className="pos-list-icon"><ReceiptText size={17} /></div><span><strong>{receipt.id}</strong><small>{receipt.date}</small></span>
        <span><strong>{money(valueOf(receipt))}</strong><small>{receipt.returned ? "Returned" : "Completed"}</small></span>
      </button>)}
      {!filtered.length && <p>No receipts match this search.</p>}
    </section>
    <section className="pos-panel">
      {selected ? <><div className="pos-receipt-print"><h2>{selected.id}</h2><p>Unique Collection · Sample receipt</p>
        {selected.lines.map((line) => {
          const product = sampleProducts.find(({ sku }) => sku === line.sku)!;
          return <div className="pos-summary-line" key={line.sku}><span>{product.name}</span><strong>{quantityLabel(line.quantity, product.unit)}</strong></div>;
        })}
        <div className="pos-summary-line"><strong>Total</strong><strong>{money(valueOf(selected))}</strong></div>
        {selected.payments.map(({ method, amount }, index) => <div key={index} className="pos-summary-line"><span>{method}</span><span>{money(amount)}</span></div>)}
      </div>{returns ? <button className="pos-primary" disabled={selected.returned} onClick={() => onRefund(selected)}><CircleCheck size={17} /> {selected.returned ? "Already returned" : "Return sample sale"}</button>
        : <button className="pos-secondary" onClick={() => window.print()}><Printer size={17} /> Print preview</button>}</>
        : <div className="pos-ops-empty"><ReceiptText size={31} /><strong>Select a receipt</strong><p>{returns ? "The original items and paid amount will appear here." : "The items and payments will appear here."}</p></div>}
    </section>
  </div>;
}

function Inventory({ stock, onStock }: { stock: Record<string, number>; onStock: (sku: string, quantity: number) => void }) {
  const [sku, setSku] = useState(sampleProducts[0].sku);
  const [mode, setMode] = useState<"receive" | "count">("receive");
  const [quantity, setQuantity] = useState("");
  const [label, setLabel] = useState(false);
  const selected = sampleProducts.find((product) => product.sku === sku)!;
  return <div className="pos-ops-columns">
    <section className="pos-panel"><h2>Stock on hand</h2>
      <div className="pos-table-wrap"><table className="pos-table"><thead><tr><th>Product</th><th>SKU</th><th>Available</th><th>Status</th></tr></thead>
        <tbody>{sampleProducts.map((item) => <tr key={item.sku}><td><strong>{item.name}</strong><small>{item.variant}</small></td><td>{item.sku}</td><td>{quantityLabel(stock[item.sku], item.unit)}</td><td><span className={stock[item.sku] <= 300 ? "pos-stock-low" : "pos-stock-ok"}>{stock[item.sku] <= 300 ? "Low stock" : "In stock"}</span></td></tr>)}</tbody>
      </table></div>
    </section>
    <section className="pos-panel"><h2>Stock adjustment</h2>
      <form className="pos-form" onSubmit={(event) => {
        event.preventDefault();
        const amount = parseHundredths(quantity);
        if (amount !== null && (selected.unit === "METER" || amount % 100 === 0) && (mode === "count" || amount > 0)) {
          onStock(sku, mode === "receive" ? stock[sku] + amount : amount);
          setQuantity("");
        }
      }}>
        <label>Product<select value={sku} onChange={(event) => { setSku(event.target.value); setLabel(false); }}>{sampleProducts.map((item) => <option key={item.sku} value={item.sku}>{item.name}</option>)}</select></label>
        <label>Action<select value={mode} onChange={(event) => setMode(event.target.value === "count" ? "count" : "receive")}><option value="receive">Receive stock</option><option value="count">Record stock count</option></select></label>
        <label>{mode === "count" ? "Counted" : "Received"} quantity ({selected.unit === "METER" ? "meters" : "pieces"})<input type="number" min={mode === "count" ? 0 : selected.unit === "METER" ? 0.01 : 1} step={selected.unit === "METER" ? "0.01" : "1"} required value={quantity} onChange={(event) => setQuantity(event.target.value)} /></label>
        <button className="pos-primary"><ClipboardList size={17} /> Save sample adjustment</button>
        <button type="button" className="pos-secondary" onClick={() => setLabel(!label)}><Package size={17} /> {label ? "Hide label" : "Preview stock label"}</button>
      </form>
      {label && <><div className="pos-receipt-print pos-label"><strong>{selected.name}</strong><BarcodeImage value={selected.sku} /><small>{selected.sku} · {money(selected.price)}</small></div><button className="pos-secondary" onClick={() => window.print()}><Printer size={17} /> Print label</button></>}
    </section>
  </div>;
}

function CashShift({ opening, onOpening, receipts, movements, onMovement, onClose, register }: Pick<Parameters<typeof PreviewOperations>[0], "opening" | "onOpening" | "receipts" | "movements" | "onMovement" | "onClose" | "register">) {
  const [amount, setAmount] = useState("");
  const [direction, setDirection] = useState("in");
  const [reason, setReason] = useState("");
  const [counted, setCounted] = useState("");
  const cash = receipts.reduce((sum, receipt) => sum + (receipt.returned ? 0 : receipt.payments.filter((payment) => payment.method === "Cash").reduce((total, payment) => total + payment.amount, 0)), 0);
  const expected = (opening ?? 0) + cash + movements.reduce((sum, movement) => sum + movement.amount, 0);
  return <div className="pos-ops-columns"><section className="pos-panel"><div className="pos-panel-heading"><h2>{opening === null ? "Open a shift" : "Cash movements"}</h2><span className="pos-stock-ok">{opening === null ? "Closed" : "Open"}</span></div>
    {opening !== null && <div className="pos-summary-line"><span>Opening float</span><strong>{money(opening)}</strong></div>}
    <form className="pos-form" onSubmit={(event) => {
      event.preventDefault();
      const value = parseHundredths(amount);
      if (value === null) return;
      if (opening === null) onOpening(value);
      else if (value > 0 && reason.trim()) onMovement({ description: reason.trim(), amount: direction === "in" ? value : -value });
      setAmount(""); setReason("");
    }}>
      {opening !== null && <><label>Movement<select value={direction} onChange={(event) => setDirection(event.target.value)}><option value="in">Cash in</option><option value="out">Cash out</option></select></label>
        <label>Reason<input required value={reason} onChange={(event) => setReason(event.target.value)} /></label></>}
      <label>{opening === null ? "Opening float (Rs)" : "Amount (Rs)"}<input required inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} /></label>
      <button className="pos-primary"><Wallet size={17} /> {opening === null ? "Open sample shift" : "Record sample movement"}</button>
    </form>
    {opening !== null && movements.map((movement, index) => <div className="pos-summary-line" key={index}><span>{movement.description}</span><strong>{money(movement.amount)}</strong></div>)}
  </section><section className="pos-panel">
    {opening !== null ? <><h2>Close shift</h2><p>Enter the cash counted in the drawer. The expected total appears after closing.</p>
      <form className="pos-form" onSubmit={(event) => { event.preventDefault(); const value = parseHundredths(counted); if (value !== null) { onClose({ expected, counted: value }); setCounted(""); setAmount(""); } }}>
        <label>Counted cash (Rs)<input required inputMode="decimal" value={counted} onChange={(event) => setCounted(event.target.value)} /></label>
        <button className="pos-primary">Close sample shift</button>
      </form></> : register ? <><h2>Shift closing report</h2><div className="pos-summary-line"><span>Expected cash</span><strong>{money(register.expected)}</strong></div><div className="pos-summary-line"><span>Counted cash</span><strong>{money(register.counted)}</strong></div><div className="pos-summary-line"><span>Over / short</span><strong>{money(register.counted - register.expected)}</strong></div></>
      : <div className="pos-ops-empty"><Wallet size={30} /><strong>No closed shift</strong></div>}
  </section></div>;
}

function Reports({ receipts }: { receipts: SampleReceipt[] }) {
  const collected = receipts.reduce((total, receipt) => total + valueOf(receipt), 0);
  const refunds = receipts.filter((receipt) => receipt.returned).reduce((total, receipt) => total + valueOf(receipt), 0);
  const tenders = Object.entries(receipts.flatMap((receipt) => receipt.returned ? [] : receipt.payments).reduce<Record<string, number>>((total, payment) => {
    total[payment.method] = (total[payment.method] ?? 0) + payment.amount;
    return total;
  }, {}));
  function exportCsv() {
    const csv = ["Tender,Amount PKR", ...tenders.map(([name, amount]) => `${name},${(amount / 100).toFixed(2)}`)].join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const link = document.createElement("a"); link.href = url; link.download = "unique-collection-sample-tenders.csv"; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <><div className="pos-stat-grid">{[["Net sales", money(collected - refunds)], ["Transactions", receipts.length], ["Refunds", money(refunds)]].map(([name, amount]) => <section className="pos-panel pos-stat" key={name}><span>{name}</span><strong>{amount}</strong></section>)}</div>
    <section className="pos-panel"><div className="pos-panel-heading"><h2>Tender breakdown</h2><button className="pos-secondary" onClick={exportCsv}><ArrowDownToLine size={16} /> Export CSV</button></div>
      {tenders.map(([name, amount]) => <div className="pos-report-row" key={name}><div><strong>{name}</strong><span>{money(amount)}</span></div><progress value={amount} max={Math.max(1, collected - refunds)} /></div>)}
      {!tenders.length && <div className="pos-ops-empty"><ChartNoAxesCombined size={28} /><p>No tender totals to show.</p></div>}
    </section></>;
}

export function PreviewOperations({ screen, receipts, stock, opening, movements, register, shiftReceipts, onRefund, onStock, onOpening, onMovement, onClose }: {
  screen: Operation; receipts: SampleReceipt[]; stock: Record<string, number>; opening: number | null; movements: SampleMovement[];
  register: Register | null; shiftReceipts: SampleReceipt[]; onRefund: (receipt: SampleReceipt) => void; onStock: (sku: string, quantity: number) => void;
  onOpening: (amount: number) => void; onMovement: (movement: SampleMovement) => void; onClose: (register: Register) => void;
}) {
  return <main className="pos-operations">
    <h1>{screen}</h1><p>{definitions[screen]}</p>
    {(screen === "Transactions" || screen === "Returns") && <Transactions key={screen} receipts={receipts} returns={screen === "Returns"} onRefund={onRefund} />}
    {screen === "Inventory" && <Inventory stock={stock} onStock={onStock} />}
    {screen === "Cash shift" && <CashShift {...{ opening, receipts: shiftReceipts, movements, register, onOpening, onMovement, onClose }} />}
    {screen === "Reports" && <Reports receipts={receipts} />}
  </main>;
}

