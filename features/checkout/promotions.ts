import { discountAmount, type Discount } from "./pricing";

export type PromotionScope = "category" | "brand" | "collection" | "season" | "article";
export type PromotionTarget = Partial<Record<PromotionScope, string>>;
export type PromotionRule = { id: string; name: string; scope: string; target: string; kind: string; value: number; startsAt: number; endsAt: number };

export function bestPromotion(rules: PromotionRule[], product: PromotionTarget | undefined, subtotal: bigint, now: number) {
  let best = { id: "", amount: 0n };
  for (const rule of rules) {
    if (!product || product[rule.scope as PromotionScope] !== rule.target || rule.startsAt > now || rule.endsAt <= now) continue;
    const discount = discountAmount(subtotal, { kind: rule.kind as Discount["kind"], value: rule.value });
    const amount = discount > subtotal ? subtotal : discount;
    if (amount > best.amount || (amount > 0n && amount === best.amount && rule.id < best.id)) best = { id: rule.id, amount };
  }
  return best;
}
