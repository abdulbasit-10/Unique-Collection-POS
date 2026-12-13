"use client";

import { useRef, useState } from "react";
import { CreditCard } from "lucide-react";
import { lineTotal, money, parseHundredths } from "./model";
import { clearPending, stagePending } from "./pending-sales";
import { type Discount, noDiscount, pricedLines } from "./pricing";

type TenderOption = { id: string; name: string };
type Item = { variantId: string; rollId: string | null; quantity: number; pricePaisa: number; taxBasisPoints: number; name: string };
type Draft = { tenderId: string; amount: string; reference: string; received: string };
type DiscountDraft = { kind: Discount["kind"]; text: string };

function readDiscountDraft({ kind, text }: DiscountDraft): Discount | null {
  const value = parseHundredths(text || "0");
  return value === null || (kind === "percent" && value > 10_000) ? null : { kind, value };
}

function pricedItems(items: Item[], discount: Discount, lineDiscounts: (Discount | null)[] = []) {
  if (lineDiscounts.includes(null)) return null;
  return pricedLines(items.map((item, index) => ({
    subtotal: BigInt(lineTotal(item.pricePaisa, item.quantity)), taxBasisPoints: item.taxBasisPoints,
    discount: lineDiscounts[index] ?? noDiscount,
  })), discount);
}

export function SalePayment({ items, tenders, scope, onSaved }: {
  items: Item[];
  scope: string;
  tenders: TenderOption[];
  onSaved: (receiptNumber: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const attempt = useRef<string | null>(null);
  const busy = useRef(false);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [kind, setKind] = useState<Discount["kind"]>("fixed");
  const [discountText, setDiscountText] = useState("");
  const [lineDrafts, setLineDrafts] = useState<DiscountDraft[]>([]);
  const [customerPhone, setCustomerPhone] = useState("");
  const [username, setUsername] = useState("");
  const [pin, setPin] = useState("");
  const [pending, setPending] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState("");

  const discount = readDiscountDraft({ kind, text: discountText });
  const lineDiscounts = lineDrafts.map(readDiscountDraft);
  const pricing = discount ? pricedItems(items, discount, lineDiscounts) : null;
  const total = Number(pricing?.total ?? 0n);
  const tax = Number(pricing?.lines.reduce((sum, line) => sum + line.taxPaisa, 0n) ?? 0n);
  const paid = drafts.reduce((sum, draft) => sum + (parseHundredths(draft.amount) ?? 0), 0);
  const locked = pending || uncertain;
  const canSubmit = Boolean(pricing && total > 0 && paid === total && drafts.every(({ amount }) => parseHundredths(amount)));

  function updateDraft(index: number, change: Partial<Draft>) {
    setDrafts(drafts.map((row, position) => position === index ? { ...row, ...change } : row));
  }

  function updateDiscount(nextKind: Discount["kind"], value: string) {
    setKind(nextKind);
    setDiscountText(value);
    adjustSinglePayment(readDiscountDraft({ kind: nextKind, text: value }), lineDiscounts);
  }

  function adjustSinglePayment(nextDiscount: Discount | null, nextLines: (Discount | null)[]) {
    if (drafts.length !== 1 || !nextDiscount) return;
    const next = pricedItems(items, nextDiscount, nextLines);
    if (next) updateDraft(0, { amount: String(Number(next.total) / 100) });
  }

  function updateLineDiscount(index: number, change: Partial<DiscountDraft>) {
    const next = lineDrafts.map((draft, position) => position === index ? { ...draft, ...change } : draft);
    setLineDrafts(next);
    adjustSinglePayment(discount, next.map(readDiscountDraft));
  }

  async function submit() {
    if (busy.current || !canSubmit) return;
    busy.current = true;
    setPending(true);
    setError("");
    attempt.current ??= crypto.randomUUID();
    try {
      const body = JSON.stringify({
          id: attempt.current,
          items: items.map(({ variantId, rollId, quantity }, index) => ({ variantId, rollId, quantity, discount: lineDiscounts[index] })),
          discount, customerPhone,
          approval: username || pin ? { username: username.trim().toLowerCase(), pin } : null,
          payments: drafts.map(({ tenderId, amount, reference, received }) => ({
            tenderId, amount: parseHundredths(amount), reference, received: received ? (parseHundredths(received) ?? 0) : null,
          })),
        });
      if (!customerPhone && !pin && !username) stagePending(scope, attempt.current, body);
      const response = await fetch("/api/sales", {
        method: "POST", headers: { "Content-Type": "application/json" }, body,
      });
      const result = await response.json();
      if (response.ok && typeof result.receiptNumber === "string") {
        clearPending(scope, attempt.current);
        setUncertain(false);
        dialog.current?.close();
        onSaved(result.receiptNumber);
        return;
      }
      if (response.status < 500) clearPending(scope, attempt.current);
      setUncertain(response.status >= 500);
      setError(typeof result.error === "string" ? result.error : "Sale could not be confirmed.");
    } catch {
      setUncertain(true);
      setError("Connection lost. Retry this payment to check whether the sale saved.");
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  return <>
    <button className="primary" disabled={!items.length || !tenders.length} onClick={() => {
      attempt.current = null;
      setKind("fixed");
      setDiscountText("");
      setLineDrafts(items.map(() => ({ kind: "fixed", text: "" })));
      setCustomerPhone("");
      setUsername("");
      setPin("");
      const initial = pricedItems(items, { kind: "fixed", value: 0 });
      setDrafts([{ tenderId: tenders[0].id, amount: String(Number(initial?.total ?? 0n) / 100), received: "", reference: "" }]);
      setError("");
      dialog.current?.showModal();
    }}><CreditCard size={18} /> Take payment</button>
    <dialog className="checkout-payment" ref={dialog} onCancel={(event) => { if (locked) event.preventDefault(); }}>
      <form onSubmit={(event) => { event.preventDefault(); void submit(); }}>
        <h2>Take payment</h2>
        <fieldset disabled={locked}>
          <legend>Bill discount</legend>
          <label>Type<select value={kind} onChange={(event) => updateDiscount(event.target.value === "percent" ? "percent" : "fixed", discountText)}>
            <option value="fixed">PKR amount</option><option value="percent">Percentage</option>
          </select></label>
          <label>Discount<input value={discountText} onChange={(event) => updateDiscount(kind, event.target.value)} inputMode="decimal" /></label>
          <details><summary>Manager approval</summary>
            <label>Username<input value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="off" /></label>
            <label>PIN<input value={pin} onChange={(event) => setPin(event.target.value)} type="password" inputMode="numeric" maxLength={6} autoComplete="off" /></label>
          </details>
        </fieldset>
        <fieldset disabled={locked}>
          <legend>Item discounts</legend>
          <details><summary>Discount individual items</summary>
            {items.map((item, index) => {
              const draft = lineDrafts[index];
              if (!draft) return null;
              return <div className="payment-row" key={`${item.variantId}/${item.rollId ?? ""}`}>
                <label>{item.name}<select aria-label={`Discount type for ${item.name}`} value={draft.kind} onChange={(event) => updateLineDiscount(index, { kind: event.target.value === "percent" ? "percent" : "fixed" })}>
                  <option value="fixed">PKR amount</option><option value="percent">Percentage</option>
                </select></label>
                <label>Discount<input aria-label={`Discount for ${item.name}`} inputMode="decimal" value={draft.text} onChange={(event) => updateLineDiscount(index, { text: event.target.value })} /></label>
              </div>;
            })}
          </details>
        </fieldset>
        <label>Customer phone (optional)<input value={customerPhone} onChange={(event) => setCustomerPhone(event.target.value)} type="tel" disabled={locked} maxLength={17} /></label>
        <p>{pricing ? <>Tax {money(tax)} · Amount due <strong>{money(total)}</strong></> : "Enter a valid discount."}</p>
        {drafts.map((draft, index) => {
          const cash = tenders.find(({ id }) => id === draft.tenderId)?.name === "Cash";
          const change = (parseHundredths(draft.received) ?? 0) - (parseHundredths(draft.amount) ?? 0);
          return <fieldset key={index} disabled={locked}><legend>Payment {index + 1}</legend>
            <label>Payment method<select value={draft.tenderId} onChange={(event) => updateDraft(index, { tenderId: event.target.value, received: "", reference: "" })}>
              {tenders.map((tender) => <option value={tender.id} key={tender.id}>{tender.name}</option>)}
            </select></label>
            <label>Amount (PKR)<input inputMode="decimal" value={draft.amount} onChange={(event) => updateDraft(index, { amount: event.target.value })} /></label>
            {cash ? <>
              <label>Cash received<input inputMode="decimal" value={draft.received} onChange={(event) => updateDraft(index, { received: event.target.value })} /></label>
              {change > 0 && <p>Change {money(change)}</p>}
            </> : <label>Reference<input value={draft.reference} onChange={(event) => updateDraft(index, { reference: event.target.value })} required maxLength={100} /></label>}
            {drafts.length > 1 && <button className="secondary" type="button" onClick={() => setDrafts(drafts.filter((_, position) => position !== index))}>Remove payment</button>}
          </fieldset>;
        })}
        <button className="secondary" type="button" disabled={locked || drafts.length >= 10} onClick={() =>
          setDrafts([...drafts, { tenderId: tenders[0].id, amount: String(Math.max(0, total - paid) / 100), received: "", reference: "" }])
        }>Add payment</button>
        {error && <p role="alert">{error}</p>}
        <button className="primary" disabled={pending || !canSubmit}>{pending ? "Saving…" : uncertain ? "Retry payment" : "Save sale"}</button>
        <button type="button" className="secondary" disabled={locked} onClick={() => dialog.current?.close()}>Cancel</button>
      </form>
    </dialog>
  </>;
}
