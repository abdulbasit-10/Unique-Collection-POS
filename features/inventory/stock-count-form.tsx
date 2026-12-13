"use client";

import { useRef, useState } from "react";
import { InventoryForm } from "./form";
import { saveCount } from "./stock-count-actions";

type CountItem = {
  key: string; description: string; sku: string; barcodes: string[];
  unit: "PIECE" | "METER"; expected: string;
};

export function StockCountForm({ items, brand }: { items: CountItem[]; brand: string }) {
  const [scope, setScope] = useState(brand ? "brand" : "selected");
  const [scanner, setScanner] = useState("");
  const [notice, setNotice] = useState("");
  const inputs = useRef(new Map<string, HTMLInputElement>());

  return <InventoryForm action={saveCount.bind(null, "submit")} title="Count sheet" submit="Submit for review">
    <label>Count name<input name="name" maxLength={120} placeholder="Opening stock check" required /></label>
    {brand ? <input type="hidden" name="scope" value="brand" /> : <label>Scope<select name="scope" value={scope} onChange={(event) => setScope(event.target.value)}>
      <option value="selected">Selected items</option><option value="full">Full store</option>
    </select></label>}
    <input type="hidden" name="brand" value={brand} />
    <label>Find by barcode or SKU<input value={scanner} onChange={(event) => setScanner(event.target.value)} onKeyDown={(event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      const query = scanner.trim().toLowerCase();
      if (!query) return;
      const matches = items.filter((item) => [item.sku, ...item.barcodes].some((value) => value.toLowerCase() === query));
      if (matches.length === 1) {
        inputs.current.get(matches[0].key)?.focus();
        setNotice("");
        setScanner("");
      } else setNotice(matches.length > 1 ? "Scan the individual fabric roll barcode." : "No matching item in this count.");
    }} /></label>
    {notice && <p role="status">{notice}</p>}
    <div className="stock-count-table"><table><thead><tr><th>Item</th><th>Expected</th><th>Counted</th></tr></thead>
      <tbody>{items.map((item) => <tr key={item.key}>
        <td>{item.description}<input type="hidden" name={`expected:${item.key}`} value={item.expected} /></td>
        <td>{item.expected} {item.unit === "METER" ? "m" : "pcs"}</td>
        <td><input ref={(element) => {
          if (element) inputs.current.set(item.key, element);
          else inputs.current.delete(item.key);
        }} name={`count:${item.key}`} aria-label={`Counted quantity for ${item.description}`} type="number" min="0"
          step={item.unit === "METER" ? ".01" : "1"} required={scope !== "selected"} /></td>
      </tr>)}</tbody>
    </table></div>
  </InventoryForm>;
}
