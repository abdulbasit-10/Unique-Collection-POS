import { database } from "../../prisma/client";
import { customerPhoneAliases, customerPhoneKey } from "../checkout/customer-phone";
import { field, InventoryError } from "../inventory/inventory";

export async function saveCustomer(locationId: string, actorId: string, data: FormData) {
  const phone = customerPhoneKey(field(data, "phone", 24));
  if (!phone) throw new InventoryError("Enter a valid customer phone.");
  const name = field(data, "name");
  const city = field(data, "city", 100, true) || null;
  return database.$transaction(async (tx) => {
    const customer = await tx.customer.upsert({ where: { locationId_phone: { locationId, phone } },
      create: { locationId, phone, name, city }, update: { name, city } });
    await tx.auditEntry.create({ data: { locationId, actorId, action: "CUSTOMER_PROFILE_SAVED", subject: customer.id, detail: {} } });
    return customer;
  });
}

export async function customerOverview(locationId: string, phone: string) {
  const saleWhere = { locationId, customerPhone: { in: customerPhoneAliases(phone) } };
  const [customer, sales, vouchers] = await database.$transaction([
    database.customer.findUnique({ where: { locationId_phone: { locationId, phone } } }),
    database.sale.findMany({ where: saleWhere, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 30,
      select: { receiptNumber: true, createdAt: true, totalPaisa: true } }),
    database.storeCreditVoucher.aggregate({ where: { locationId, saleReturn: { sale: saleWhere } }, _sum: { remainingPaisa: true } }),
  ], { isolationLevel: "RepeatableRead" });
  return { customer, sales, availableVoucherPaisa: vouchers._sum.remainingPaisa ?? 0n };
}
