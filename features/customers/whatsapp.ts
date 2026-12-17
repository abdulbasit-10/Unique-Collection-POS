import { customerPhoneKey } from "../checkout/customer-phone";

export function whatsappReceipt(phone: string | null, store: string, receipt: string, total: string) {
  const international = phone && customerPhoneKey(phone);
  if (!international || !/^\+[1-9]\d{7,14}$/.test(international)) return null;
  const message = `${store}\nReceipt ${receipt}\nTotal ${total}`;
  return `https://wa.me/${international.slice(1)}?text=${encodeURIComponent(message)}`;
}
