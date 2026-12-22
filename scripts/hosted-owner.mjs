import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { PrismaClient } from "../prisma/generated/client/index.js";

const hostedUrl = new URL(process.env.DATABASE_URL ?? "");
if (hostedUrl.hostname !== "db.prisma.io" || hostedUrl.pathname !== "/postgres" ||
    (hostedUrl.searchParams.get("schema") ?? "public") !== "public") {
  throw new Error("Set DATABASE_URL to the direct hosted POS database URL in this terminal.");
}

const hosted = new PrismaClient({ datasourceUrl: hostedUrl.toString() });
try {
  if (!process.argv.includes("--copy")) {
    console.log("Hosted staff accounts:", await hosted.staffAccount.count());
  } else {
    const localUrl = new URL(parseEnv(readFileSync(".env", "utf8")).DATABASE_URL ?? "");
    if (!["localhost", "127.0.0.1", "[::1]"].includes(localUrl.hostname) ||
        localUrl.pathname !== "/unique_collection_pos" ||
        (localUrl.searchParams.get("schema") ?? "public") !== "public") {
      throw new Error("Expected the local POS public database in .env.");
    }

    const local = new PrismaClient({ datasourceUrl: localUrl.toString() });
    const source = await (async () => {
      try {
        const owner = await local.staffAccount.findUnique({
          where: { username: "owner", role: "OWNER", active: true },
          select: { username: true, displayName: true, role: true, passwordHash: true, pinHash: true },
        });
        const stores = await local.location.findMany({ take: 2, select: { name: true } });
        if (!owner || stores.length !== 1) throw new Error("Expected an active local owner and exactly one local store.");
        return { owner, store: stores[0] };
      } finally {
        await local.$disconnect();
      }
    })();

    await hosted.$transaction(async (tx) => {
      if (await tx.staffAccount.count()) throw new Error("Hosted database already has a staff account.");
      const stores = await tx.location.findMany({ take: 2, select: { id: true } });
      if (stores.length > 1) throw new Error("Hosted browser approval requires exactly one store.");
      if (!stores.length) await tx.location.create({ data: source.store });
      await tx.staffAccount.create({ data: source.owner });
      await tx.tender.upsert({ where: { name: "Cash" }, create: { name: "Cash" }, update: {} });
    }, { isolationLevel: "Serializable", maxWait: 10_000, timeout: 45_000 });
    console.log("Hosted owner is ready. Sign in with your existing owner credentials.");
  }
} catch (error) {
  console.error(error.code ? `Database request failed (${error.code}).` : error.message);
  process.exitCode = 1;
} finally {
  await hosted.$disconnect();
}
