import type { PromotionTarget } from "./promotions";

export type Unit = "PIECE" | "METER";
export type Product = {
  promotionTarget?: PromotionTarget;
  sku: string;
  variantId: string;
  rollId: string | null;
  brand: string;
  name: string;
  imageUrl?: string;
  detail: string;
  category: string;
  unit: Unit;
  designNumber: string;
  barcodes: string[];
  pricePaisa: number;
  taxBasisPoints: number;
  stockHundredths: number;
  color: string;
};

export type Line = { sku: string; quantity: number };


export function parseHundredths(value: string) {
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(value.trim())) return null;
  const [whole, fraction = ""] = value.trim().split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

export function lineTotal(price: number, quantity: number) {
  return Number((BigInt(price) * BigInt(quantity) + 50n) / 100n);
}

const formatter = new Intl.NumberFormat("en-PK", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
export const money = (paisa: number) => `Rs ${formatter.format(paisa / 100)}`;
export const quantityLabel = (amount: number, unit: Unit) =>
  `${formatter.format(amount / 100)} ${unit === "METER" ? "m" : "pcs"}`;



