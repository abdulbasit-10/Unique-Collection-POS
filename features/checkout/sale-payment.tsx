"use client";

import { Text, useTranslation } from "../presentation/language";
import { pulseDrawer, type PrintAgent } from "../../public/offline-counter/print-client.js";
import { useRef, useState } from "react";
import { CreditCard } from "lucide-react";
import { lineTotal, money, parseHundredths } from "./model";
import { clearPending, stagePending } from "./pending-sales";
import { type Discount, noDiscount, pricedLines } from "./pricing";
import { isCustomerCredit, isStoreCredit } from "../payments/tender";
import { bestPromotion, type PromotionRule, type PromotionTarget } from "./promotions";

type TenderOption = { id: string; name: string };
type Item = { variantId: string; rollId: string | null; quantity: number; pricePaisa: number; taxBasisPoints: number; name: string; promotionTarget?: PromotionTarget };
type Draft = { tenderId: string; amount: string; reference: string; received: string };
type DiscountDraft = { kind: Discount["kind"]; text: string };

function readDiscountDraft({ kind, text }: DiscountDraft): Discount | null {
  const value = parseHundredths(text || "0");
  return value === null || (kind === "percent" && value > 10_000) ? null : { kind, value };
}

function pricedItems(items: Item[], discount: Discount, lineDiscounts: (Discount | null)[], promotions: PromotionRule[]) {
  if (lineDiscounts.includes(null)) return null;
  const now = Date.now();
  let promotionTotal = 0n;
  const priced = pricedLines(items.map((item, index) => {
    const subtotal = BigInt(lineTotal(item.pricePaisa, item.quantity));
    const manual = lineDiscounts[index] ?? noDiscount;
    const amount = discount.value || manual.value ? 0n : bestPromotion(promotions, item.promotionTarget, subtotal, now, item.rollId ? 0 : item.quantity / 100).amount;
    promotionTotal += amount;
    return { subtotal, taxBasisPoints: item.taxBasisPoints, discount: amount ? { kind: "fixed", value: Number(amount) } : manual };
  }), discount);
  return priced && { ...priced, promotionTotal };
}

export function SalePayment({ items, tenders, scope, onSaved, exchangeCredit, salespeople = [], printAgent, promotions = [] }: {
  items: Item[];
  scope: string;
  tenders: TenderOption[];
  onSaved: (receiptNumber: string, drawerFailed?: boolean) => void;
  printAgent?: PrintAgent | null;
  exchangeCredit?: { code: string; balance: number };
  salespeople?: { id: string; displayName: string }[];
  promotions?: PromotionRule[];
}) {
  const t = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const attempt = useRef<string | null>(null);
  const busy = useRef(false);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [kind, setKind] = useState<Discount["kind"]>("fixed");
  const [discountText, setDiscountText] = useState("");
  const [lineDrafts, setLineDrafts] = useState<DiscountDraft[]>([]);
  const [customerPhone, setCustomerPhone] = useState("");
  const [salespersonId, setSalespersonId] = useState("");
  const [customerMatch, setCustomerMatch] = useState<{ phone: string; message: string; availableCreditPaisa?: number }>();
  const [username, setUsername] = useState("");
  const [pin, setPin] = useState("");
  const [pending, setPending] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState("");

  const discount = readDiscountDraft({ kind, text: discountText });
  const lineDiscounts = lineDrafts.map(readDiscountDraft);
  const pricing = discount ? pricedItems(items, discount, lineDiscounts, promotions) : null;
  const total = Number(pricing?.total ?? 0n);
  const tax = Number(pricing?.lines.reduce((sum, line) => sum + line.taxPaisa, 0n) ?? 0n);
  const paid = drafts.reduce((sum, draft) => sum + (parseHundredths(draft.amount) ?? 0), 0);
  const locked = pending || uncertain;
  const canSubmit = Boolean(pricing && total > 0 && paid === total && drafts.every(({ amount }) => parseHundredths(amount)));

  async function lookUpCustomer() {
    const phone = customerPhone;
    try {
      const response = await fetch("/api/customer-lookup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phone }) });
      const result = await response.json();
      setCustomerMatch({ phone, message: response.ok ? (typeof result.name === "string" ? result.name : result.found ? "Returning customer found for this phone." : "No previous sale for this phone. You can attach it to this sale.") : result.error ?? "Customer lookup unavailable.",
        availableCreditPaisa: response.ok && Number.isSafeInteger(result.availableCreditPaisa) ? result.availableCreditPaisa : undefined });
    } catch {
      setCustomerMatch({ phone, message: "Customer lookup unavailable. You can still save the phone with the sale." });
    }
  }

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
    const next = pricedItems(items, nextDiscount, nextLines, promotions);
    if (!next) return;
    if (exchangeCredit && drafts[0].reference === exchangeCredit.code) {
      setDrafts(initialPayments(Number(next.total)));
    } else updateDraft(0, { amount: String(Number(next.total) / 100) });
  }

  function initialPayments(totalPaisa: number): Draft[] {
    const creditTender = tenders.find(({ name }) => isStoreCredit(name));
    const other = tenders.find(({ name }) => name === "Cash") ?? tenders.find(({ name }) => !isStoreCredit(name) && !isCustomerCredit(name));
    const cashDraft = { tenderId: (other ?? tenders[0]).id, amount: String(totalPaisa / 100), received: "", reference: "" };
    if (!exchangeCredit || !creditTender || totalPaisa <= 0) return [cashDraft];
    const applied = Math.min(totalPaisa, exchangeCredit.balance);
    const creditDraft = { tenderId: creditTender.id, amount: String(applied / 100), received: "", reference: exchangeCredit.code };
    if (applied < totalPaisa && other) return [creditDraft, { ...cashDraft, amount: String((totalPaisa - applied) / 100) }];
    return [creditDraft];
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
          discount, customerPhone, salespersonId,
          approval: username || pin ? { username: username.trim().toLowerCase(), pin } : null,
          payments: drafts.map(({ tenderId, amount, reference, received }) => ({
            tenderId, amount: parseHundredths(amount), reference, received: received ? (parseHundredths(received) ?? 0) : null,
          })),
        });
      const usesVoucher = drafts.some(({ tenderId }) => isStoreCredit(tenders.find(({ id }) => id === tenderId)?.name));
      if (!customerPhone && !pin && !username && !usesVoucher) stagePending(scope, attempt.current, body);
      const response = await fetch("/api/sales", {
        method: "POST", headers: { "Content-Type": "application/json" }, body,
      });
      const result = await response.json();
      if (response.ok && typeof result.receiptNumber === "string") {
        clearPending(scope, attempt.current);
        setUncertain(false);
        dialog.current?.close();
        const cash = drafts.some((draft) => tenders.some((tender) => tender.id === draft.tenderId && tender.name === "Cash"));
        const drawerFailed = Boolean(cash && printAgent && !await pulseDrawer(printAgent, result.receiptNumber));
        onSaved(result.receiptNumber, drawerFailed);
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
    <button className="primary" disabled={pending || !items.length || !tenders.length} onClick={() => {
      attempt.current = null;
      setKind("fixed");
      setDiscountText("");
      setLineDrafts(items.map(() => ({ kind: "fixed", text: "" })));
      setCustomerPhone("");
      setSalespersonId("");
      setCustomerMatch(undefined);
      setUsername("");
      setPin("");
      const initial = pricedItems(items, noDiscount, [], promotions);
      setDrafts(initialPayments(Number(initial?.total ?? 0n)));
      setError("");
      dialog.current?.showModal();
    }}><CreditCard size={18} /> <Text>Take payment</Text></button>
    <dialog className="checkout-payment" ref={dialog} onCancel={(event) => { if (locked) event.preventDefault(); }}>
      <form onSubmit={(event) => { event.preventDefault(); void submit(); }}>
        <h2><Text>Take payment</Text></h2>
        {!!pricing?.promotionTotal && <p><Text>Promotion discount</Text> {money(Number(pricing.promotionTotal))}</p>}
        <fieldset disabled={locked}>
          <legend><Text>Bill discount</Text></legend>
          <label><Text>Type</Text><select value={kind} onChange={(event) => updateDiscount(event.target.value === "percent" ? "percent" : "fixed", discountText)}>
            <option value="fixed"><Text>PKR amount</Text></option><option value="percent"><Text>Percentage</Text></option>
          </select></label>
          <label><Text>Discount</Text><input value={discountText} onChange={(event) => updateDiscount(kind, event.target.value)} inputMode="decimal" /></label>
          <details><summary><Text>Manager approval</Text></summary>
            <label><Text>Username</Text><input value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="off" /></label>
            <label><Text>PIN</Text><input value={pin} onChange={(event) => setPin(event.target.value)} type="password" inputMode="numeric" maxLength={6} autoComplete="off" /></label>
          </details>
        </fieldset>
        <fieldset disabled={locked}>
          <legend><Text>Item discounts</Text></legend>
          <details><summary><Text>Discount individual items</Text></summary>
            {items.map((item, index) => {
              const draft = lineDrafts[index];
              if (!draft) return null;
              return <div className="payment-row" key={`${item.variantId}/${item.rollId ?? ""}`}>
                <label>{item.name}<select aria-label={`Discount type for ${item.name}`} value={draft.kind} onChange={(event) => updateLineDiscount(index, { kind: event.target.value === "percent" ? "percent" : "fixed" })}>
                  <option value="fixed"><Text>PKR amount</Text></option><option value="percent"><Text>Percentage</Text></option>
                </select></label>
                <label><Text>Discount</Text><input aria-label={`Discount for ${item.name}`} inputMode="decimal" value={draft.text} onChange={(event) => updateLineDiscount(index, { text: event.target.value })} /></label>
              </div>;
            })}
          </details>
        </fieldset>
        <label><Text>Customer phone (optional)</Text><input value={customerPhone} onChange={(event) => setCustomerPhone(event.target.value)} type="tel" disabled={locked} maxLength={24} /></label>
        <button className="secondary" type="button" disabled={locked || !customerPhone.trim()} onClick={() => void lookUpCustomer()}><Text>Find customer</Text></button>
        {customerMatch?.phone === customerPhone && <p role="status"><Text>{customerMatch.message}</Text>
          {customerMatch.availableCreditPaisa !== undefined && <> · <Text>Available udhaar</Text> {money(customerMatch.availableCreditPaisa)}</>}
        </p>}
        {salespeople.length > 0 && <label><Text>Salesperson (optional)</Text><select value={salespersonId} onChange={(event) => setSalespersonId(event.target.value)} disabled={locked}>
          <option value="">{t("Unassigned")}</option>
          {salespeople.map(({ id, displayName }) => <option key={id} value={id}>{displayName}</option>)}
        </select></label>}
        <p>{pricing ? <><Text>Tax</Text> {money(tax)} · <Text>Amount due</Text> <strong>{money(total)}</strong></> : <Text>Enter a valid discount.</Text>}</p>
        {drafts.map((draft, index) => {
          const tenderName = tenders.find(({ id }) => id === draft.tenderId)?.name;
          const cash = tenderName === "Cash";
          const change = (parseHundredths(draft.received) ?? 0) - (parseHundredths(draft.amount) ?? 0);
          return <fieldset key={index} disabled={locked}><legend><Text>Payment</Text> {index + 1}</legend>
            <label><Text>Payment method</Text><select value={draft.tenderId} onChange={(event) => updateDraft(index, { tenderId: event.target.value, received: "", reference: "" })}>
              {tenders.map((tender) => <option value={tender.id} key={tender.id}>{t(tender.name)}</option>)}
            </select></label>
            <label><Text>Amount (PKR)</Text><input inputMode="decimal" value={draft.amount} onChange={(event) => updateDraft(index, { amount: event.target.value })} /></label>
            {cash ? <>
              <label><Text>Cash received</Text><input inputMode="decimal" value={draft.received} onChange={(event) => updateDraft(index, { received: event.target.value })} /></label>
              {change > 0 && <p><Text>Change</Text> {money(change)}</p>}
            </> : isCustomerCredit(tenderName) ? <p><Text>Use a registered customer's phone for udhaar.</Text></p> : <label><Text>{isStoreCredit(tenderName) ? "Scan or enter voucher code" : "Reference"}</Text><input value={draft.reference} onChange={(event) => updateDraft(index, { reference: event.target.value })} required maxLength={100} /></label>}
            {drafts.length > 1 && <button className="secondary" type="button" onClick={() => setDrafts(drafts.filter((_, position) => position !== index))}><Text>Remove payment</Text></button>}
          </fieldset>;
        })}
        <button className="secondary" type="button" disabled={locked || drafts.length >= 10} onClick={() =>
          setDrafts([...drafts, { tenderId: tenders[0].id, amount: String(Math.max(0, total - paid) / 100), received: "", reference: "" }])
        }><Text>Add payment</Text></button>
        {error && <p role="alert"><Text>{error}</Text></p>}
        <button className="primary" disabled={pending || !canSubmit}><Text>{pending ? "Saving…" : uncertain ? "Retry payment" : "Save sale"}</Text></button>
        <button type="button" className="secondary" disabled={locked} onClick={() => dialog.current?.close()}><Text>Cancel</Text></button>
      </form>
    </dialog>
  </>;
}
