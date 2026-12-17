export const STORE_CREDIT_TENDER = "Store credit";

export function isCustomerCredit(name: string | undefined) {
  return /^(customer credit|udhaar)$/i.test(name?.trim() ?? "");
}

export function isStoreCredit(name: string | undefined) {
  return name?.trim().toLowerCase() === STORE_CREDIT_TENDER.toLowerCase();
}
