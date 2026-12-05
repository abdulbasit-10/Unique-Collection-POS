import { PrismaClient } from "./generated/client";

const globalDatabase = globalThis as typeof globalThis & {
  posDatabase?: { clientClass: unknown; client: PrismaClient };
};

// Fast Refresh keeps globalThis alive when Prisma regenerates its model delegates.
const cached = globalDatabase.posDatabase;
export const database: PrismaClient = cached && cached.clientClass === PrismaClient
  ? cached.client
  : new PrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalDatabase.posDatabase = { clientClass: PrismaClient, client: database };
}

