import { cookies } from "next/headers";

const receiptDefaults = { width: 80, header: "Unique Collection", policy: "Keep this receipt for returns.", autoPrint: true };
const labelDefaults = { width: 40, height: 30, brand: true, design: true, category: true, price: true, stacked: true };
export const printSize = (input: unknown, fallback: number) => {
  const value = Number(input);
  return Number.isInteger(value) && value >= 20 && value <= 150 ? value : fallback;
};

export async function printSettings(counterId: string) {
  const store = await cookies();
  const read = (part: string): Record<string, unknown> => {
    try { return JSON.parse(store.get(`uc_print_${part}_${counterId}`)?.value ?? "{}"); }
    catch { return {}; }
  };
  const receipt = read("receipt") ?? {};
  const labels = read("label") ?? {};
  return {
    receipt: {
      width: printSize(receipt.width, receiptDefaults.width),
      header: typeof receipt.header === "string" ? receipt.header.slice(0, 80) : receiptDefaults.header,
      policy: typeof receipt.policy === "string" ? receipt.policy.slice(0, 240) : receiptDefaults.policy,
      autoPrint: typeof receipt.autoPrint === "boolean" ? receipt.autoPrint : receiptDefaults.autoPrint,
    },
    labels: {
      width: printSize(labels.width, labelDefaults.width), height: printSize(labels.height, labelDefaults.height),
      brand: labels.brand !== false, design: labels.design !== false, category: labels.category !== false,
      price: labels.price !== false, stacked: labels.stacked !== false,
    },
  };
}
