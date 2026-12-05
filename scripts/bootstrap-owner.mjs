import { randomBytes, scryptSync } from "node:crypto";
import { PrismaClient } from "../prisma/generated/client/index.js";

const username = process.env.POS_BOOTSTRAP_USERNAME?.trim().toLowerCase();
const password = process.env.POS_BOOTSTRAP_PASSWORD;
const storeName = process.env.POS_BOOTSTRAP_STORE?.trim();
if (!username || !/^[a-z0-9._-]{1,60}$/.test(username) ||
    !password || password.length < 12 || password.length > 128 || !storeName) {
  throw new Error("Set POS_BOOTSTRAP_USERNAME, POS_BOOTSTRAP_PASSWORD (12–128 characters) and POS_BOOTSTRAP_STORE.");
}

const database = new PrismaClient();
const salt = randomBytes(16).toString("hex");
const passwordHash = `${salt}:${scryptSync(password, salt, 64).toString("hex")}`;
const pin = process.env.POS_BOOTSTRAP_PIN;
if (pin && !/^\d{6}$/.test(pin)) throw new Error("POS_BOOTSTRAP_PIN must contain six digits.");
const pinSalt = randomBytes(16).toString("hex");
const pinHash = pin ? `${pinSalt}:${scryptSync(pin, pinSalt, 64).toString("hex")}` : null;
try {
  await database.$transaction(async (tx) => {
    if (await tx.staffAccount.count()) throw new Error("A staff account already exists.");
    const locations = await tx.location.findMany({ take: 2 });
    if (locations.length > 1) throw new Error("Counter setup requires one store.");
    if (!locations.length) await tx.location.create({ data: { name: storeName } });
    await tx.staffAccount.create({ data: { username, displayName: username, passwordHash, pinHash, role: "OWNER" } });
    await tx.tender.upsert({ where: { name: "Cash" }, create: { name: "Cash" }, update: {} });
  }, { isolationLevel: "Serializable" });
  console.log("Owner created. Sign in as the owner to approve the counter browser.");
} finally {
  await database.$disconnect();
}

