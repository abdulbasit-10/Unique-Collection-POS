import type { Unit } from "../checkout/model";

export type SampleProduct = { sku: string; name: string; category: string; variant: string; unit: Unit; price: number; stock: number; photo: number };
export type SampleLine = { sku: string; quantity: number };
export type SamplePayment = { method: string; amount: number };
export type SampleReceipt = { id: string; date: string; lines: SampleLine[]; payments: SamplePayment[]; returned?: boolean };
export type SampleMovement = { description: string; amount: number };
export const sampleProducts: SampleProduct[] = [
  { sku: "UC-RTW-104", name: "Classic Cotton Kurta", category: "Ready-to-Wear", variant: "Ivory · Medium", unit: "PIECE", price: 425000, stock: 1800, photo: 0 },
  { sku: "UC-WC-208", name: "Signature Waistcoat", category: "Waistcoats", variant: "Charcoal · Large", unit: "PIECE", price: 685000, stock: 800, photo: 1 },
  { sku: "UC-US-315", name: "Premium Wash & Wear", category: "Unstitched", variant: "Sage · 4.5 m suit", unit: "PIECE", price: 545000, stock: 1200, photo: 2 },
  { sku: "UC-RTW-122", name: "Heritage Eid Kurta", category: "Ready-to-Wear", variant: "Midnight · Large", unit: "PIECE", price: 525000, stock: 500, photo: 3 },
  { sku: "UC-FB-406", name: "Egyptian Cotton", category: "Fabric", variant: "Ivory · Roll 06", unit: "METER", price: 185000, stock: 2450, photo: 4 },
  { sku: "UC-FB-412", name: "Textured Linen", category: "Fabric", variant: "Terracotta · Roll 12", unit: "METER", price: 215000, stock: 275, photo: 5 },
];
export const openingCart: SampleLine[] = [{ sku: "UC-RTW-104", quantity: 100 }, { sku: "UC-FB-406", quantity: 250 }];
export const initialReceipts: SampleReceipt[] = [
  { id: "UC-0107", date: "11:42 AM", lines: [{ sku: "UC-WC-208", quantity: 100 }], payments: [{ method: "Card", amount: 685000 }] },
  { id: "UC-0106", date: "10:14 AM", lines: [{ sku: "UC-RTW-122", quantity: 100 }], payments: [{ method: "Cash", amount: 525000 }] },
];
export const sampleTenders = ["Cash", "Card", "Bank transfer", "JazzCash / Easypaisa"];
