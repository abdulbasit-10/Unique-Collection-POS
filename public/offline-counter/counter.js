import { printReceipt, pulseDrawer } from "./print-client.js";
import { urdu } from "./messages.js";

const element = (id) => document.getElementById(id);
const api = "/api/offline-counter";
const currency = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 2 });
const money = (paisa) => `Rs ${currency.format(Number(paisa) / 100)}`;
let language = "en", lastMessage = "Opening local sale storage…", lastValues = {}, selectedReceipt;
const t = (value) => language === "ur" && Object.hasOwn(urdu, value) ? urdu[value] : value;
const say = (message, values = {}) => {
  lastMessage = message;
  lastValues = values;
  element("status").textContent = t(message).replace(/\{(\w+)\}/g, (part, key) => values[key] ?? part);
};
const originalText = new Map();
const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
while (walker.nextNode()) {
  const node = walker.currentNode;
  if (Object.hasOwn(urdu, node.data.trim())) originalText.set(node, node.data.trim());
}

function applyLanguage(value) {
  language = value === "ur" ? "ur" : "en";
  document.documentElement.lang = `${language}-PK`;
  document.documentElement.dir = language === "ur" ? "rtl" : "ltr";
  for (const [node, text] of originalText) node.data = t(text);
  const toggle = element("language");
  toggle.lang = language === "ur" ? "en" : "ur";
  toggle.textContent = language === "ur" ? "English" : "اردو";
  say(lastMessage, lastValues);
}

function preferredLanguage() {
  try { return localStorage.getItem("uc-offline-language") ?? state?.language; }
  catch { return state?.language; }
}

element("language").onclick = () => {
  const next = language === "ur" ? "en" : "ur";
  try { localStorage.setItem("uc-offline-language", next); } catch { /* The current page can still switch languages. */ }
  applyLanguage(next);
  if (database) void refresh();
};
const key = (product) => `${product.variantId}/${product.rollId ?? ""}`;
let database, state, selected, busy = false;
const cart = new Map();

function request(req) {
  return new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
}

function transactionDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onabort = tx.onerror = () => reject(tx.error ?? new Error("Local sale could not be saved."));
  });
}

function storage() {
  const open = indexedDB.open("uc-offline-counter", 2);
  open.onupgradeneeded = ({ oldVersion }) => {
    if (oldVersion < 1) {
      open.result.createObjectStore("counter");
      open.result.createObjectStore("receipts", { keyPath: "sale.id" });
    }
    open.result.createObjectStore("return-drafts", { keyPath: "id" });
  };
  return request(open);
}

async function write(store, operation) {
  const tx = database.transaction(store, "readwrite");
  const done = transactionDone(tx);
  operation(tx.objectStore(store));
  await done;
}

const getState = () => request(database.transaction("counter").objectStore("counter").get("current"));
const receipts = () => request(database.transaction("receipts").objectStore("receipts").getAll());
const returnDrafts = () => request(database.transaction("return-drafts").objectStore("return-drafts").getAll());
const queuedReturn = (draft) => draft.items && !draft.code && !draft.conflict;
const uncheckedDraft = (draft) => !draft.items && draft.receiptFound !== true;
let returnSelection;

function eligibleReturn(active, sales, drafts, receipt) {
  const cached = active.returnReceipts?.find((sale) => sale.receiptNumber === receipt);
  const local = sales.find((sale) => sale.scope === active.scope && sale.receiptNumber === receipt);
  const lines = cached?.lines ?? local?.returnLines;
  if (!lines) return null;
  return lines.flatMap((line) => {
    const reserved = drafts.filter((draft) => draft.scope === active.scope && draft.receipt === receipt && !draft.conflict &&
      (!cached || !draft.code || draft.syncedAt >= active.issuedAt)).flatMap((draft) => draft.items ?? [])
      .filter((item) => item.key === line.key).reduce((sum, item) => sum + item.quantity, 0);
    const returned = line.returned + reserved;
    return returned < line.quantity && Date.now() <= line.until ? [{ ...line, returned }] : [];
  });
}

function refundAmount(line, quantity) {
  const sold = BigInt(line.quantity);
  const share = (units) => (BigInt(line.amount) * BigInt(units) + sold / 2n) / sold;
  return Number(share(line.returned + quantity) - share(line.returned));
}

async function updateCounter(update) {
  const tx = database.transaction("counter", "readwrite");
  const done = transactionDone(tx);
  const store = tx.objectStore("counter");
  const current = store.get("current");
  let updated, failure;
  current.onsuccess = () => {
    try {
      const active = current.result;
      if (!active || active.id !== state?.id) throw new Error("The counter changed. Reopen offline checkout.");
      update(active);
      updated = active;
      store.put(active, "current");
    } catch (error) { failure = error; tx.abort(); }
  };
  await done.catch((error) => { throw failure ?? error; });
  state = updated;
}

function hundredths(value) {
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(value)) throw new Error("Enter a number with up to two decimal places.");
  const [whole, fraction = ""] = value.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

function lineAmount(product, quantity) {
  const subtotal = (BigInt(product.pricePaisa) * BigInt(quantity) + 50n) / 100n;
  return subtotal + (subtotal * BigInt(product.taxBasisPoints) + 5000n) / 10000n;
}

const total = () => [...cart.values()].reduce((sum, item) => sum + lineAmount(item.product, item.quantity), 0n);
const permitted = () => state && !state.locked && Date.now() <= Date.parse(state.expiresAt);
const cashSelected = () => element("tender").value === state?.tenderId;

function refreshTender() {
  const cash = cashSelected();
  element("cash-label").hidden = !cash;
  element("cash").required = cash;
  element("reference-label").hidden = cash;
  element("reference").required = !cash;
}

function textNode(tag, text) {
  const node = document.createElement(tag);
  node.textContent = t(text);
  return node;
}

function renderBill() {
  element("cart").replaceChildren(...[...cart.entries()].map(([id, { product, quantity }]) => {
    const row = document.createElement("tr");
    const remove = textNode("button", "Remove");
    remove.type = "button";
    remove.onclick = () => { cart.delete(id); renderBill(); };
    row.append(textNode("td", product.name), textNode("td", String(quantity / 100)), textNode("td", money(lineAmount(product, quantity))));
    row.append(document.createElement("td")); row.lastChild.append(remove);
    return row;
  }));
  element("total").textContent = `${t("Total")} ${money(total())}`;
  element("save").disabled = busy || !permitted() || !cart.size;
  element("hold").disabled = busy || !permitted() || !cart.size || Boolean(state?.held);
  element("recall").disabled = busy || !permitted() || Boolean(cart.size) || !state?.held;
}

function showReceipt(entry) {
  selectedReceipt = entry.receiptNumber;
  element("receipt-title").textContent = t("Offline receipt");
  const body = element("receipt-body");
  body.replaceChildren(textNode("p", entry.receiptNumber), textNode("p", new Date(entry.recordedAt).toLocaleString("en-PK")),
    ...entry.lines.map((line) => textNode("p", `${line.name} × ${line.quantity / 100} · ${money(line.amount)}`)),
    textNode("p", `${t("Total")} ${money(entry.sale.payments[0].amount)}`),
    textNode("p", entry.sale.payments[0].received == null ? `${t(entry.tenderName)} · ${t("Ref")} ${entry.sale.payments[0].reference}` : `${t("Cash received")} ${money(entry.sale.payments[0].received)} · ${t("Change")} ${money(entry.sale.payments[0].received - entry.sale.payments[0].amount)}`),
    textNode("p", entry.synced ? "Synced to POS" : "Saved on this counter · sync pending"));
  element("receipt").hidden = false;
}

async function refresh() {
  const all = (await receipts()).sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));
  const pending = all.filter((entry) => !entry.synced);
  const drafts = state && !state.locked ? (await returnDrafts()).filter((draft) => draft.scope === state.scope) : [];
  const pendingReturns = drafts.filter(queuedReturn);
  element("connection").textContent = t(navigator.onLine ? "Browser online" : "Offline");
  element("queue").textContent = `${pending.length} ${t("receipts waiting to sync")} · ${pendingReturns.length} ${t("returns waiting to sync")}`;
  element("prepare").disabled = busy || !navigator.onLine || pending.length > 0 || pendingReturns.length > 0;
  element("sync").disabled = busy || !navigator.onLine || !(pending.length || pendingReturns.length || drafts.some(uncheckedDraft));
  element("lock").disabled = busy || !state || state.locked;
  element("checkout").hidden = !permitted();
  element("return-draft").hidden = !permitted();
  element("save-return").hidden = returnSelection === undefined;
  element("save-return").disabled = busy;
  const tender = element("tender").value || state?.tenderId;
  element("tender").replaceChildren(...(state?.tenders ?? []).map((item) => {
    const option = textNode("option", item.name); option.value = item.id; return option;
  }));
  if (state?.tenders?.some((item) => item.id === tender)) element("tender").value = tender;
  refreshTender();
  element("catalogue").replaceChildren(...(state?.products ?? []).map((product) => {
    const option = textNode("option", product.name);
    option.value = product.sku;
    return option;
  }));
  element("history").replaceChildren(...all.slice(0, 40).map((entry) => {
    const row = document.createElement("li");
    const button = textNode("button", `${entry.receiptNumber} · ${t(entry.synced ? "Synced" : "Pending")}`);
    button.onclick = () => showReceipt(entry);
    row.append(button);
    return row;
  }));
  element("return-history").replaceChildren(...drafts.map((draft) => {
    const status = draft.code ? `${t("Voucher")} ${draft.code}` : draft.conflict ? `${t("Review needed")}: ${t(draft.conflict)}` : t(draft.items ? "Accepted on this counter · credit pending sync" :
      draft.receiptFound ? "Receipt confirmed · review items online" : "Draft for online review");
    const row = textNode("li", `${draft.receipt} · ${status} `);
    if (draft.items) {
      const print = textNode("button", "Print return slip");
      print.onclick = async () => {
        selectedReceipt = `RET-${draft.id.toUpperCase()}`;
        element("receipt-title").textContent = t("Offline return");
        element("receipt-body").replaceChildren(textNode("p", `${t("Return")} ${draft.id}`), textNode("p", `${t("Original receipt")} ${draft.receipt}`),
          textNode("p", `${t("Store credit")} ${money(draft.amount)}`), textNode("p", status));
        element("receipt").hidden = false;
        await printSelected();
      };
      row.append(print, " ");
    }
    if (navigator.onLine && (!draft.items || draft.conflict)) {
      const review = textNode("a", "Review in Returns");
      review.href = `/returns?receipt=${encodeURIComponent(draft.receipt)}`;
      const clear = textNode("button", "Clear draft");
      clear.onclick = () => working(() => write("return-drafts", (store) => store.delete(draft.id)));
      row.append(review, " ", clear);
    }
    return row;
  }));
  renderBill();
}

async function send(body) {
  const response = await fetch(api, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error ?? "The operation could not be confirmed."), { status: response.status });
  return result;
}

async function working(operation) {
  if (busy) return;
  busy = true;
  try { await refresh(); await operation(); }
  catch (error) { say(error.message); }
  finally { busy = false; await refresh(); }
}

async function sync() {
  if (!navigator.onLine || (!(await receipts()).some((entry) => !entry.synced) &&
      !(await returnDrafts()).some((draft) => draft.scope === state?.scope && (queuedReturn(draft) || uncheckedDraft(draft))))) return;
  await working(async () => {
    const pending = (await receipts()).filter((entry) => !entry.synced).sort((a, b) => a.permitId.localeCompare(b.permitId) || a.sequence - b.sequence);
    for (const entry of pending) {
      await send({ operation: "sync", packet: entry });
      await write("receipts", (store) => store.put({ ...entry, synced: true }));
    }
    const returns = (await returnDrafts()).filter((draft) => draft.scope === state?.scope && queuedReturn(draft))
      .sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
    let conflicts = 0;
    for (const draft of returns) {
      try {
        const { code } = await send({ operation: "return", packet: draft });
        await write("return-drafts", (store) => store.put({ ...draft, code, syncedAt: new Date().toISOString() }));
      } catch (error) {
        if (error.status !== 409) throw error;
        await write("return-drafts", (store) => store.put({ ...draft, conflict: error.message }));
        conflicts++;
      }
    }
    const drafts = (await returnDrafts()).filter((draft) => draft.scope === state?.scope && uncheckedDraft(draft));
    for (const draft of drafts) {
      const { found } = await send({ operation: "check-return-draft", receipt: draft.receipt });
      if (found) await write("return-drafts", (store) => store.put({ ...draft, receiptFound: true }));
    }
    say(conflicts ? "Review flagged returns before issuing credit." : "Offline checkout queue synced.");
  });
}

function saveLocally({ tenderId, cash, reference }) {
  const tx = database.transaction(["counter", "receipts"], "readwrite");
  const done = transactionDone(tx);
  let saved, failure;
  const current = tx.objectStore("counter").get("current");
  current.onsuccess = () => {
    try {
      const active = current.result;
      if (!active || active.locked || active.id !== state.id || Date.now() > Date.parse(active.expiresAt)) throw new Error("Offline preparation expired or changed. Reconnect before taking payment.");
      const bill = total();
      const tender = active.tenders.find((row) => row.id === tenderId);
      const isCash = tenderId === active.tenderId;
      if (bill <= 0n || bill > 999999999999n || !tender) throw new Error("Check the bill and payment method.");
      if (isCash ? cash === null || BigInt(cash) < bill : !reference) throw new Error("Enter enough cash or the completed payment reference.");
      const products = new Map(active.products.map((product) => [key(product), product]));
      const items = [...cart.entries()].map(([id, item]) => {
        const product = products.get(id);
        if (!product || product.stockHundredths < item.quantity) throw new Error("Stock changed on this browser. Review the bill.");
        product.stockHundredths -= item.quantity;
        return { variantId: product.variantId, rollId: product.rollId, quantity: item.quantity };
      });
      if (active.nextNumber > 99999 || items.length > 100) throw new Error("This offline receipt exceeds the supported sequence or line limit.");
      const sequence = active.nextNumber++;
      saved = {
        permitId: active.id, sequence, recordedAt: new Date().toISOString(), synced: false,
        scope: active.scope,
        receiptNumber: `OFF-${active.id.toUpperCase()}-${String(sequence).padStart(5, "0")}`,
        lines: [...cart.values()].map(({ product, quantity }) => ({ name: product.name, quantity, amount: Number(lineAmount(product, quantity)) })),
        tenderName: tender.name, sale: { id: crypto.randomUUID(), items, payments: [{ tenderId, amount: Number(bill), received: cash, reference }] },
      };
      saved.returnLines = [...cart.entries()].flatMap(([key, { product, quantity }]) => {
        const rule = active.returnCategories?.find((category) => category.name === product.category);
        const amount = Number(lineAmount(product, quantity));
        return rule?.refundsAllowed && amount > 0 ? [{ key, name: product.name, unit: product.unit, quantity, returned: 0, amount,
          until: Date.parse(saved.recordedAt) + rule.returnDays * 86_400_000 }] : [];
      });
      tx.objectStore("counter").put(active, "current");
      tx.objectStore("receipts").add(saved);
    } catch (error) { failure = error; tx.abort(); }
  };
  return done.then(() => saved, (error) => { throw failure ?? error; });
}

async function prepare(automatic = false) {
  if ((await receipts()).some((entry) => !entry.synced) || (await returnDrafts()).some((draft) => draft.scope === state?.scope && queuedReturn(draft))) {
    throw new Error("Sync the checkout queue before preparing a fresh counter.");
  }
  const issued = await send({ operation: "prepare" });
  if (automatic && state?.scope !== issued.scope) return;
  const held = state?.scope === issued.scope ? state.held : null;
  state = { ...issued, nextNumber: 1, locked: false, held };
  applyLanguage(preferredLanguage());
  await write("counter", (store) => store.put(state, "current"));
  cart.clear();
  element("add").hidden = true;
  returnSelection = undefined;
  element("return-lines").replaceChildren();
  say("Prepared for {location}. Offline sales can be recorded until {time}.", {
    location: state.location, time: new Date(state.expiresAt).toLocaleTimeString(`${language}-PK`, { timeZone: "Asia/Karachi" }),
  });
}
element("prepare").onclick = () => working(() => prepare());
element("sync").onclick = () => void sync();
element("lock").onclick = () => working(async () => {
  await updateCounter((active) => { active.locked = true; delete active.printAgent; });
  cart.clear(); element("add").hidden = true;
  element("receipt").hidden = true;
  returnSelection = undefined;
  element("return-lines").replaceChildren();
  say("Offline counter locked. Sign in online to prepare it again.");
});
element("tender").onchange = refreshTender;
element("hold").onclick = () => working(async () => {
  await updateCounter((active) => {
    if (active.locked || active.held) throw new Error("Another held bill is already stored or the counter is locked.");
    active.held = [...cart.entries()].map(([id, line]) => ({ id, quantity: line.quantity }));
  });
  cart.clear();
  say("Bill held on this device.");
});
element("recall").onclick = () => working(async () => {
  let restored;
  await updateCounter((active) => {
    if (active.locked || !active.held || cart.size) throw new Error("A held bill cannot be recalled now.");
    restored = active.held.map(({ id, quantity }) => {
      const product = active.products.find((item) => key(item) === id);
      if (!product || product.stockHundredths < quantity) throw new Error("The held bill requires stock that is no longer available offline.");
      return [id, { product, quantity }];
    });
    active.held = null;
  });
  for (const [id, line] of restored) cart.set(id, line);
  say("Held bill recalled.");
});
element("lookup").onsubmit = (event) => {
  event.preventDefault();
  const query = element("search").value.trim().toLowerCase();
  const matches = state.products.filter((p) => [p.sku, ...p.barcodes].some((code) => code.toLowerCase() === query));
  if (matches.length !== 1) { say("Scan a known barcode or enter an exact SKU."); return; }
  selected = matches[0];
  const already = cart.get(key(selected))?.quantity ?? 0;
  const remaining = selected.stockHundredths - already;
  if (remaining < (selected.unit === "PIECE" ? 100 : 1)) { say("No more prepared stock for this item."); return; }
  element("item-name").textContent = `${selected.name} · ${t(selected.unit === "PIECE" ? "pieces" : "meters")}`;
  element("quantity").min = selected.unit === "PIECE" ? "1" : ".01";
  element("quantity").step = element("quantity").min;
  element("quantity").max = String(remaining / 100);
  element("quantity").value = selected.unit === "PIECE" ? "1" : "";
  element("add").hidden = false;
  element("quantity").focus();
};
element("add").onsubmit = (event) => {
  event.preventDefault();
  try {
    const quantity = hundredths(element("quantity").value);
    const id = key(selected);
    const sum = quantity + (cart.get(id)?.quantity ?? 0);
    if (!quantity || sum > selected.stockHundredths || (selected.unit === "PIECE" && quantity % 100 !== 0)) throw new Error("Quantity exceeds prepared stock.");
    cart.set(id, { product: selected, quantity: sum });
    if (sum === selected.stockHundredths) say("This bill uses the last prepared stock for this item.");
    element("add").hidden = true;
    element("search").value = "";
    element("search").focus();
    renderBill();
  } catch (error) { say(error.message); }
};
element("payment").onsubmit = (event) => {
  event.preventDefault();
  void working(async () => {
    const cash = cashSelected() ? hundredths(element("cash").value.trim()) : null;
    const reference = cashSelected() ? null : element("reference").value.trim();
    const entry = await saveLocally({ tenderId: element("tender").value, cash, reference });
    state = await getState();
    cart.clear();
    element("cash").value = "";
    element("reference").value = "";
    showReceipt(entry);
    const failed = cash !== null && state.printAgent && !await pulseDrawer(state.printAgent, entry.receiptNumber);
    say(failed ? "Cash drawer could not be confirmed." : "Receipt saved on this device and ready to print.");
  }).then(() => sync());
};
element("return-draft").onsubmit = (event) => {
  event.preventDefault();
  void working(async () => {
    const receipt = element("return-receipt").value.trim().toUpperCase();
    const note = element("return-note").value.trim();
    if (!returnSelection || receipt !== returnSelection.receipt || !/^[A-Z0-9-]{1,96}$/.test(receipt) || !note) throw new Error("Look up the receipt and enter a reason.");
    const selection = returnSelection;
    const items = selection.rows.flatMap(({ key, quantity, condition }) => quantity.value && Number(quantity.value) > 0 ?
      [{ key, quantity: hundredths(quantity.value), condition: condition.value }] : []);
    const tx = database.transaction(["counter", "receipts", "return-drafts"], "readwrite");
    const done = transactionDone(tx);
    const drafts = tx.objectStore("return-drafts");
    let draft;
    try {
      const [active, sales, allDrafts] = await Promise.all([
        request(tx.objectStore("counter").get("current")), request(tx.objectStore("receipts").getAll()), request(drafts.getAll()),
      ]);
      if (!active || active.id !== state?.id || active.locked || Date.now() > Date.parse(active.expiresAt)) throw new Error("Prepare this counter first.");
      draft = { id: crypto.randomUUID(), scope: active.scope, receipt, note };
      if (selection.lines) {
        if (!items.length) throw new Error("Enter a quantity for at least one item.");
        const current = eligibleReturn(active, sales, allDrafts, receipt);
        const amount = items.reduce((sum, item) => {
          const line = current?.find(({ key }) => key === item.key);
          if (!line || item.quantity > line.quantity - line.returned || (line.unit === "PIECE" && item.quantity % 100 !== 0)) {
            throw new Error("The quantity available to return changed. Find the receipt again.");
          }
          return sum + refundAmount(line, item.quantity);
        }, 0);
        if (!Number.isSafeInteger(amount) || amount <= 0 || !active.creditAvailable) throw new Error("Store credit is unavailable for this return.");
        Object.assign(draft, { permitId: active.id, recordedAt: new Date().toISOString(), items, amount });
      }
      drafts.add(draft);
    } catch (error) {
      try { tx.abort(); } catch { /* The transaction already aborted. */ }
      await done.catch(() => {});
      throw error;
    }
    await done;
    element("return-draft").reset();
    element("return-lines").replaceChildren();
    returnSelection = undefined;
    if (draft.items) say("Return accepted for {amount} in store credit. Print the slip. The voucher becomes usable after sync.", { amount: money(draft.amount) });
    else say("Return draft saved. Review the original sale online.");
  }).then(() => sync());
};
element("return-receipt").oninput = () => {
  returnSelection = undefined;
  element("return-lines").replaceChildren();
  element("save-return").hidden = true;
};
element("find-return").onclick = () => working(async () => {
  const receipt = element("return-receipt").value.trim().toUpperCase();
  if (!permitted() || !/^[A-Z0-9-]{1,96}$/.test(receipt)) throw new Error("Enter a valid receipt number.");
  const lines = eligibleReturn(state, await receipts(), await returnDrafts(), receipt);
  returnSelection = { receipt, lines, rows: [] };
  const container = element("return-lines");
  container.replaceChildren();
  element("save-return").textContent = t(lines ? "Accept return for store credit" : "Save for online review");
  if (!lines) return say("Receipt is unavailable offline. Include the items and quantities in the reason to save a draft.");
  if (!lines.length) return say("No cached lines have eligible quantities left to return.");
  const total = textNode("p", `${t("Store credit")} ${money(0)}`);
  for (const line of lines) {
    const available = line.quantity - line.returned;
    const row = document.createElement("fieldset");
    const quantity = document.createElement("input");
    quantity.type = "number"; quantity.min = "0"; quantity.max = String(available / 100);
    quantity.step = line.unit === "PIECE" ? "1" : "0.01";
    const label = textNode("label", "Return quantity"); label.append(quantity);
    const condition = document.createElement("select");
    for (const value of ["SELLABLE", "DAMAGED"]) {
      const option = textNode("option", value === "SELLABLE" ? "Sellable" : "Damaged"); option.value = value; condition.append(option);
    }
    const stock = textNode("label", "Stock condition"); stock.append(condition);
    row.append(textNode("legend", `${line.name} · ${available / 100} ${t("available")}`), label, stock);
    container.append(row);
    returnSelection.rows.push({ key: line.key, quantity, condition });
    quantity.oninput = () => {
      const amount = returnSelection.rows.reduce((sum, item, index) => {
        if (!item.quantity.value || !item.quantity.validity.valid) return sum;
        return sum + refundAmount(lines[index], Math.round(Number(item.quantity.value) * 100));
      }, 0);
      total.textContent = `${t("Store credit")} ${money(amount)}`;
    };
  }
  container.append(total);
  say("Original receipt found. Select the items and stock condition.");
});
async function printSelected() {
  if (!selectedReceipt || !await printReceipt(state?.printAgent, selectedReceipt, element("receipt"))) window.print();
}
element("print").onclick = printSelected;
async function reconnect() {
  await sync();
  if (navigator.onLine && state && !state.locked && !cart.size && !returnSelection && !(await receipts()).some((entry) => !entry.synced) &&
      !(await returnDrafts()).some((entry) => entry.scope === state.scope && queuedReturn(entry))) {
    await working(() => prepare(true));
  } else await refresh();
}
window.addEventListener("online", () => { if (database) void reconnect(); });
window.addEventListener("offline", () => { if (database) void refresh(); });

async function start() {
  database = await storage();
  state = await getState();
  applyLanguage(preferredLanguage());
  if ("serviceWorker" in navigator && navigator.onLine) {
    try {
      await navigator.serviceWorker.register("./sw.js");
      await navigator.serviceWorker.ready;
    } catch {
      await refresh();
      element("prepare").disabled = true;
      say("Offline page caching is unavailable. Use a supported browser on localhost or HTTPS.");
      return;
    }
  }
  await refresh();
  say(permitted() ? "Offline checkout ready." : "Sign in and prepare this counter while online.");
  await reconnect();
}
start().catch((error) => say(error.message));
