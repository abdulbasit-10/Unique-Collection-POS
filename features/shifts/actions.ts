"use server";

import { revalidatePath } from "next/cache";
import { database } from "../../prisma/client";
import { Prisma } from "../../prisma/generated/client";
import { staffSession } from "../access/session";
import { parseHundredths } from "../checkout/model";

const denominations = [5000, 1000, 500, 100, 75, 50, 20, 10, 5, 2, 1];
export type ShiftState = { ok: boolean; message: string };

export async function changeShift(operation: "open" | "cash" | "close", _: ShiftState, data: FormData): Promise<ShiftState> {
  const session = await staffSession();
  if (!session) return { ok: false, message: "Sign in on a registered counter first." };
  if (!["open", "cash", "close"].includes(operation)) return { ok: false, message: "Unknown shift operation." };
  const scope = { locationId: session.counter.locationId, cashierId: session.staff.id };

  try {
    const result = await database.$transaction(async (tx): Promise<ShiftState> => {
      const shift = await tx.counterShift.findFirst({ where: { ...scope, closedAt: null } });
      if (operation === "open") {
        const opening = parseHundredths(String(data.get("opening") ?? ""));
        if (shift || opening === null) return { ok: false, message: shift ? "A shift is already open." : "Enter a valid opening float." };
        await tx.counterShift.create({ data: { ...scope, openingPaisa: BigInt(opening) } });
        return { ok: true, message: "Shift opened." };
      }
      if (!shift || data.get("shift") !== shift.id) return { ok: false, message: "The shift changed. Reload the page." };
      if (operation === "cash") {
        const amount = parseHundredths(String(data.get("amount") ?? ""));
        const reason = String(data.get("reason") ?? "").trim();
        const direction = data.get("direction");
        if (!amount || !reason || reason.length > 300 || (direction !== "in" && direction !== "out")) {
          return { ok: false, message: "Enter an amount, direction and reason." };
        }
        await tx.cashMovement.create({ data: {
          shiftId: shift.id, amountPaisa: BigInt(direction === "in" ? amount : -amount), reason, actorId: scope.cashierId,
        } });
        return { ok: true, message: "Cash movement saved." };
      }
      let countedPaisa = 0n;
      const denominationCounts: Record<string, number> = {};
      for (const denomination of denominations) {
        const quantity = String(data.get(`rs-${denomination}`) ?? "").trim() || "0";
        if (!/^\d{1,6}$/.test(quantity)) return { ok: false, message: "Denomination counts must be whole numbers." };
        denominationCounts[denomination] = Number(quantity);
        countedPaisa += BigInt(quantity) * BigInt(denomination * 100);
      }
      const cash = await tx.payment.aggregate({
        where: { sale: { shiftId: shift.id, locationId: scope.locationId }, tender: { name: "Cash" } },
        _sum: { amountPaisa: true },
      });
      const refunds = await tx.saleRefund.aggregate({ where: { saleReturn: { shiftId: shift.id }, tender: { name: "Cash" } }, _sum: { amountPaisa: true } });
      const movements = await tx.cashMovement.aggregate({ where: { shiftId: shift.id }, _sum: { amountPaisa: true } });
      const expectedPaisa = shift.openingPaisa + (cash._sum.amountPaisa ?? 0n) + (movements._sum.amountPaisa ?? 0n) - (refunds._sum.amountPaisa ?? 0n);
      await tx.counterShift.update({ where: { id: shift.id }, data: {
        closedAt: new Date(), countedPaisa, expectedPaisa,
      } });
      await tx.auditEntry.create({ data: {
        locationId: scope.locationId, actorId: scope.cashierId, subject: shift.id, action: "SHIFT_CLOSED",
        detail: denominationCounts,
      } });
      return { ok: true, message: "Shift closed. Review the Z-report." };
    }, { isolationLevel: "Serializable" });
    if (result.ok) {
      revalidatePath("/shift");
      revalidatePath("/");
    }
    return result;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return { ok: false, message: "The shift changed during this action. Refresh and retry." };
    }
    console.error("Shift change failed", error instanceof Error ? error.name : "Unknown error");
    return { ok: false, message: "Unable to save the shift action." };
  }
}

