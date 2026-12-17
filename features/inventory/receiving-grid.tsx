"use client";

import { Text } from "../presentation/language";
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";

type Variant = { sku: string; name: string; unit: "PIECE" | "METER" };
type Row = { id: number; sku: string; quantity: string; cost: string; roll: string; barcode: string };
const emptyRow = (id: number): Row => ({ id, sku: "", quantity: "", cost: "", roll: "", barcode: "" });

export function ReceivingGrid({ variants }: { variants: Variant[] }) {
  const [rows, setRows] = useState<Row[]>(() => [emptyRow(0)]);
  const [manual, setManual] = useState(false);
  const [manualLines, setManualLines] = useState("");
  const bySku = new Map(variants.map((variant) => [variant.sku, variant]));
  const lines = rows.map((row) => {
    const columns = [row.sku, row.quantity, row.cost];
    if (bySku.get(row.sku)?.unit === "METER") columns.push(row.roll, row.barcode);
    return columns.join(" | ");
  }).join("\n");

  function edit(id: number, values: Partial<Row>) {
    setRows((current) => current.map((row) => row.id === id ? { ...row, ...values } : row));
  }

  return <div className="grn-lines">
    <button type="button" className="secondary" onClick={() => setManual(!manual)}><Text>{manual ? "Use product grid" : "Paste stock lines"}</Text></button>
    {manual ? <label><Text>Stock lines</Text><textarea name="lines" required rows={5} value={manualLines} onChange={(event) => setManualLines(event.target.value)}
      placeholder={"SKU | Quantity | Unit cost (PKR)\nFabric SKU | Meters | Unit cost (PKR) | Roll reference | Optional brand barcode"} /></label> : <>
        <input type="hidden" name="lines" value={lines} />
        {rows.map((row, index) => {
          const fabric = bySku.get(row.sku)?.unit === "METER";
          return <fieldset className="grn-row" key={row.id}><legend><Text>Stock line</Text> {index + 1}</legend>
            <label><Text>Product variant</Text><select required value={row.sku} onChange={(event) => edit(row.id, { sku: event.target.value, roll: "", barcode: "" })}>
              <option value=""><Text>Select product variant</Text></option>
              {variants.map((variant) => <option key={variant.sku} value={variant.sku}>{variant.name} · {variant.sku}</option>)}
            </select></label>
            <div className="grn-row-pair">
              <label><Text>Quantity</Text> (<Text>{fabric ? "Meters" : "Pieces"}</Text>)<input type="number" required min={fabric ? ".01" : "1"} step={fabric ? ".01" : "1"} value={row.quantity} onChange={(event) => edit(row.id, { quantity: event.target.value })} /></label>
              <label><Text>Unit cost (PKR)</Text><input type="number" min="0" step=".01" required value={row.cost} onChange={(event) => edit(row.id, { cost: event.target.value })} /></label>
            </div>
            {fabric && <><label><Text>Roll reference</Text><input required pattern="[^|]+" value={row.roll} onChange={(event) => edit(row.id, { roll: event.target.value })} /></label>
              <label><Text>Brand barcode (optional)</Text><input pattern="[^|]+" value={row.barcode} onChange={(event) => edit(row.id, { barcode: event.target.value })} /></label></>}
            {rows.length > 1 && <button type="button" className="secondary" onClick={() => setRows(rows.filter(({ id }) => id !== row.id))}><Trash2 size={16} /> <Text>Remove line</Text></button>}
          </fieldset>;
        })}
        <button className="secondary" type="button" disabled={rows.length >= 50} onClick={() => setRows([...rows, emptyRow(Math.max(...rows.map(({ id }) => id)) + 1)])}><Plus size={16} /> <Text>Add stock line</Text></button>
      </>}
  </div>;
}
