"use client";

import { useRef, useState } from "react";
import { lineTotal, money, parseHundredths } from "./model";
import { clearPending, stagePending } from "./pending-sales";
import { type Discount, pricedLines } from "./pricing";

type TenderOption = { id: string; name: string };
type Item = { variantId: string; rollId: string | null; quantity: number; pricePaisa: number; taxBasisPoints: number };
type Draft = { tenderId: string; amount: string; reference: string; received: string };

function pricedItems(items: Item[], discount: Discount) {
  return pricedLines(items.map((item) => ({
    subtotal: BigInt(lineTotal(item.pricePaisa, item.quantity)), taxBasisPoints: item.taxBasisPoints,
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
  const [customerPhone, setCustomerPhone] = useState("");
  const [username, setUsername] = useState("");
  const [pin, setPin] = useState("");
  const [pending, setPending] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState("");

  const discountValue = parseHundredths(discountText || "0");
  const discount = { kind, value: discountValue ?? 0 };
  const pricing = discountValue === null || (kind === "percent" && discountValue > 10_000) ? null : pricedItems(items, discount);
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
    const parsed = parseHundredths(value || "0");
    if (drafts.length === 1 && parsed !== null && (nextKind !== "percent" || parsed <= 10_000)) {
      const next = pricedItems(items, { kind: nextKind, value: parsed });
      if (next) updateDraft(0, { amount: String(Number(next.total) / 100) });
    }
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
          items: items.map(({ variantId, rollId, quantity }) => ({ variantId, rollId, quantity })),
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
      setCustomerPhone("");
      setUsername("");
      setPin("");
      const initial = pricedItems(items, { kind: "fixed", value: 0 });
      setDrafts([{ tenderId: tenders[0].id, amount: String(Number(initial?.total ?? 0n) / 100), received: "", reference: "" }]);
      setError("");
      dialog.current?.showModal();
    }}>Take payment</button>
    <dialog ref={dialog} onCancel={(event) => { if (locked) event.preventDefault(); }}>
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

