import { customerPhoneKey } from "../checkout/customer-phone";

export function whatsappNumber(phone: string | null) {
  const international = phone && customerPhoneKey(phone);
  return international && /^\+[1-9]\d{7,14}$/.test(international) ? international.slice(1) : null;
}

function whatsappDraft(phone: string | null, message: string) {
  const number = whatsappNumber(phone);
  return number ? `https://wa.me/${number}?text=${encodeURIComponent(message.toWellFormed())}` : null;
}

export function whatsappReceipt(phone: string | null, store: string, receipt: string, total: string) {
  return whatsappDraft(phone, `${store}\nReceipt ${receipt}\nTotal ${total}`);
}

export const defaultReminderTemplate = "Assalam-o-alaikum {customer}, your pending udhaar balance at {store} is {balance}. Please contact us if you have any questions. Thank you.";
export const reminderTemplateMax = 400;

export function validReminderTemplate(template: string) {
  return template.length <= reminderTemplateMax && template.includes("{balance}") &&
    !/[{}]/.test(template.replace(/\{(?:customer|store|balance)\}/g, ""));
}

export function whatsappReminder(phone: string, template: string | null, customer: string, store: string, balancePaisa: bigint) {
  if (balancePaisa <= 0n) return null;
  const balance = `PKR ${(balancePaisa / 100n).toLocaleString("en-PK")}.${String(balancePaisa % 100n).padStart(2, "0")}`;
  const source = template && validReminderTemplate(template) ? template : defaultReminderTemplate;
  const values: Record<string, string> = { customer, store, balance };
  return whatsappDraft(phone, source.replace(/\{(customer|store|balance)\}/g, (_, token: string) => values[token]));
}
