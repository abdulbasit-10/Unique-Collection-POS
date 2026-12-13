export type Discount = { kind: "fixed" | "percent"; value: number };
export const noDiscount: Discount = { kind: "fixed", value: 0 };

export function discountAmount(subtotal: bigint, discount: Discount) {
  if (discount.kind === "fixed") return BigInt(discount.value);
  return (subtotal * BigInt(discount.value) + 5000n) / 10_000n;
}

export function pricedLines(lines: { subtotal: bigint; taxBasisPoints: number; discount?: Discount }[], discount: Discount) {
  const subtotal = lines.reduce((sum, line) => sum + line.subtotal, 0n);
  const reductions = lines.map((line) => discountAmount(line.subtotal, line.discount ?? noDiscount));
  if (reductions.some((amount, index) => amount < 0n || amount > lines[index].subtotal)) return null;
  const afterLineDiscounts = subtotal - reductions.reduce((sum, amount) => sum + amount, 0n);
  const amount = discountAmount(afterLineDiscounts, discount);
  if (amount < 0n || amount > afterLineDiscounts) return null;
  let consumed = 0n;
  let allocated = 0n;
  const priced = lines.map((line, index) => {
    consumed += line.subtotal - reductions[index];
    const share = afterLineDiscounts ? amount * consumed / afterLineDiscounts : 0n;
    const discountPaisa = reductions[index] + share - allocated;
    allocated = share;
    const net = line.subtotal - discountPaisa;
    const taxPaisa = (net * BigInt(line.taxBasisPoints) + 5000n) / 10_000n;
    return { discountPaisa, taxPaisa, total: net + taxPaisa };
  });
  return { subtotal, discountPaisa: subtotal - afterLineDiscounts + amount, lines: priced, total: priced.reduce((sum, line) => sum + line.total, 0n) };
}
