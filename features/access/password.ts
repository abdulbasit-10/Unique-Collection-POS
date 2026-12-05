import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

export function digest(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(password, salt, 64).toString("hex")}`;
}

export function verifyPassword(password: string, hash: string) {
  const [salt, stored] = hash.split(":");
  if (!salt || !/^[a-f0-9]{128}$/.test(stored ?? "")) return false;
  return timingSafeEqual(scryptSync(password, salt, 64), Buffer.from(stored, "hex"));
}
