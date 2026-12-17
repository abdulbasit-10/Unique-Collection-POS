import { database } from "../../prisma/client";
import { validReminderTemplate, whatsappReminder } from "./whatsapp";

export async function reminderDraft(locationId: string, customerId: string) {
  return database.$transaction(async (tx) => {
    const customer = await tx.customer.findFirst({ where: { id: customerId, locationId }, select: {
      name: true, phone: true, location: { select: { name: true, udhaarReminderTemplate: true } },
    } });
    if (!customer) return null;
    const ledger = await tx.customerCreditEntry.aggregate({ where: { customerId }, _sum: { amountPaisa: true } });
    return whatsappReminder(customer.phone, customer.location.udhaarReminderTemplate, customer.name, customer.location.name, ledger._sum.amountPaisa ?? 0n);
  }, { isolationLevel: "RepeatableRead" });
}

export async function saveReminderTemplate(locationId: string, actorId: string, template: string) {
  if (!validReminderTemplate(template)) return false;
  await database.$transaction(async (tx) => {
    await tx.location.update({ where: { id: locationId }, data: { udhaarReminderTemplate: template } });
    await tx.auditEntry.create({ data: { locationId, actorId, subject: locationId, action: "UDHAAR_REMINDER_TEMPLATE_SAVED", detail: {} } });
  });
  return true;
}
