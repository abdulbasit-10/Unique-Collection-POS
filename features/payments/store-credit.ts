import { randomBytes } from "node:crypto";
import type { Prisma } from "../../prisma/generated/client";
import { digest } from "../access/password";

export class StoreCreditError extends Error {}

function normalizedCode(value: string) {
  return value.trim().toUpperCase();
}

export function voucherReference(code: string) {
  return digest(normalizedCode(code));
}

/** Issues credit against a completed return in the caller's transaction. */
export async function issueCredit(tx: Prisma.TransactionClient, origin: { returnId: string } | { unreceiptedReturnId: string }, locationId: string, amountPaisa: bigint) {
  if (amountPaisa <= 0n) throw new StoreCreditError("Store credit requires a positive refund amount.");
  return tx.storeCreditVoucher.create({
    data: { code: `UCV-${randomBytes(12).toString("hex").toUpperCase()}`, ...origin, locationId, issuedPaisa: amountPaisa, remainingPaisa: amountPaisa },
  });
}

/** Validates and spends a voucher atomically as part of the sale. */
export async function redeemCredit(tx: Prisma.TransactionClient, locationId: string, code: string, paymentId: string, amountPaisa: bigint) {
  const clean = normalizedCode(code);
  if (!/^UCV-[A-F0-9]{24}$/.test(clean) || amountPaisa <= 0n) throw new StoreCreditError("Enter a valid store credit voucher.");
  const updated = await tx.storeCreditVoucher.updateMany({
    where: { code: clean, locationId, remainingPaisa: { gte: amountPaisa } },
    data: { remainingPaisa: { decrement: amountPaisa } },
  });
  if (!updated.count) throw new StoreCreditError("Voucher is unavailable or has insufficient credit.");
  const voucher = await tx.storeCreditVoucher.findUniqueOrThrow({ where: { code: clean }, select: { id: true } });
  await tx.storeCreditRedemption.create({ data: { voucherId: voucher.id, paymentId, amountPaisa } });
}
