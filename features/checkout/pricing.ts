export type Discount = { kind: "fixed" | "percent"; value: number };

export function discountAmount(subtotal: bigint, discount: Discount) {
  if (discount.kind === "fixed") return BigInt(discount.value);
  return (subtotal * BigInt(discount.value) + 5000n) / 10_000n;
}

export function pricedLines(lines: { subtotal: bigint; taxBasisPoints: number }[], discount: Discount) {
  const subtotal = lines.reduce((sum, line) => sum + line.subtotal, 0n);
  const amount = discountAmount(subtotal, discount);
  if (amount < 0n || amount > subtotal) return null;
  let consumed = 0n;
  let allocated = 0n;
  const priced = lines.map((line) => {
    consumed += line.subtotal;
    const share = subtotal ? amount * consumed / subtotal : 0n;
    const discountPaisa = share - allocated;
    allocated = share;
    const net = line.subtotal - discountPaisa;
    const taxPaisa = (net * BigInt(line.taxBasisPoints) + 5000n) / 10_000n;
    return { discountPaisa, taxPaisa, total: net + taxPaisa };
  });
  return { subtotal, discountPaisa: amount, lines: priced, total: priced.reduce((sum, line) => sum + line.total, 0n) };
}
