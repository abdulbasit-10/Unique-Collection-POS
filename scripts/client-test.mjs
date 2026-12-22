import { randomBytes, randomUUID } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";

const target = new URL(process.env.DATABASE_URL ?? "");
if (!["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) || target.pathname !== "/unique_collection_pos") {
  throw new Error("Client testing requires the local Unique Collection PostgreSQL database.");
}
const share = process.argv.includes("--share");
const port = share ? "3101" : "3100";
const previewSchema = process.argv.find((arg) => arg.startsWith("--preview-schema="))?.slice("--preview-schema=".length);
if (previewSchema !== undefined && (!share || !/^pos_client_preview_[0-9a-f]{16}$/.test(previewSchema))) {
  throw new Error("Pass a valid sample preview schema with --share.");
}
const main = new URL(target);
main.searchParams.set("schema", "public");
const { PrismaClient } = await import("../prisma/generated/client/index.js");
const mainDb = new PrismaClient({ datasourceUrl: main.toString() });
const syncOnly = process.argv.includes("--sync-owner-only");
const { ownerIdentity, sampleSchemas } = await (async () => {
  try {
    const owners = await mainDb.staffAccount.findMany({
      where: { role: "OWNER", active: true },
      select: { username: true, displayName: true, passwordHash: true, pinHash: true, role: true },
    });
    const ownerIdentity = owners.find(({ username }) => username === "owner") ?? (owners.length === 1 ? owners[0] : undefined);
    if (!ownerIdentity) throw new Error("Client testing requires an existing active Owner in the main POS.");
    const sampleSchemas = syncOnly ? await mainDb.$queryRaw`
      SELECT schema_name FROM information_schema.schemata
      WHERE schema_name = 'pos_client_test' OR schema_name ~ '^pos_client_preview_[0-9a-f]{16}$'
    ` : [];
    return { ownerIdentity, sampleSchemas };
  } finally {
    await mainDb.$disconnect();
  }
})();

async function syncSampleOwner(tx, seeded) {
  const sampleOwner = await tx.staffAccount.findUniqueOrThrow({ where: { id: seeded.actorId } });
  if (sampleOwner.role !== "OWNER") throw new Error("The sample fixture owner has an unexpected role.");
  const credentialsChanged = sampleOwner.username !== ownerIdentity.username ||
    sampleOwner.passwordHash !== ownerIdentity.passwordHash || sampleOwner.pinHash !== ownerIdentity.pinHash;
  if (!credentialsChanged && sampleOwner.active && sampleOwner.displayName === ownerIdentity.displayName) return;
  if (credentialsChanged || !sampleOwner.active) {
    await tx.staffSession.deleteMany({ where: { staffId: sampleOwner.id } });
  }
  await tx.staffAccount.update({ where: { id: sampleOwner.id }, data: { ...ownerIdentity, active: true } });
}

if (syncOnly) {
  for (const { schema_name: schema } of sampleSchemas) {
    target.searchParams.set("schema", schema);
    const sampleDb = new PrismaClient({ datasourceUrl: target.toString() });
    try {
      const ready = await sampleDb.$transaction(async (tx) => {
        const seeded = await tx.auditEntry.findFirst({ where: { action: "CLIENT_TEST_SEEDED" } });
        if (!seeded) return false;
        await syncSampleOwner(tx, seeded);
        return true;
      });
      if (ready) console.log(`Existing Owner login ready in ${schema}`);
    } finally {
      await sampleDb.$disconnect();
    }
  }
  process.exit(0);
}

target.searchParams.set("schema", share ? previewSchema ?? `pos_client_preview_${randomBytes(8).toString("hex")}` : "pos_client_test");
process.env.DATABASE_URL = target.toString();
process.env.POS_PRINT_AGENT_TOKEN = "";
process.env.POS_LOCAL_CASHIER_ID = "";
process.env.POS_CLIENT_TEST = "1";

const migration = spawnSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"], { stdio: "inherit" });
if (migration.status !== 0) throw new Error("Client test migrations failed.");

const db = new PrismaClient();
const ago = (days) => new Date(Date.now() - days * 86_400_000);
try {
  await db.$transaction(async (tx) => {
    const seeded = await tx.auditEntry.findFirst({ where: { action: "CLIENT_TEST_SEEDED" } });
    if (seeded) {
      await syncSampleOwner(tx, seeded);
      return;
    }
    if (await tx.location.count() || await tx.staffAccount.count()) throw new Error("The client test schema already contains another setup.");
    const location = await tx.location.create({ data: { name: "Unique Collection · Test Store" } });
    const owner = await tx.staffAccount.create({ data: ownerIdentity });
    const locationId = location.id, actorId = owner.id;
    const shift = await tx.counterShift.create({ data: { locationId, cashierId: actorId, openingPaisa: 250000n } });
    const cash = await tx.tender.upsert({ where: { name: "Cash" }, create: { name: "Cash" }, update: { active: true } });
    for (const name of ["Card", "Bank transfer", "Store credit"]) {
      await tx.tender.upsert({ where: { name }, create: { name }, update: { active: true } });
    }
    const credit = await tx.tender.findUniqueOrThrow({ where: { name: "Customer credit" } });
    const pieces = await tx.category.create({ data: { name: "Ready to wear", unit: "PIECE", attributeKeys: [] } });
    const fabric = await tx.category.create({ data: { name: "Fabric", unit: "METER", attributeKeys: [] } });
    const brand = await tx.brand.create({ data: { name: "Sample Studio" } });
    const collection = await tx.collection.create({ data: { name: "Winter Essentials", season: "Winter", year: new Date().getFullYear() } });
    const supplier = await tx.supplier.create({ data: { name: "Sample Textiles" } });
    const purchase = await tx.purchase.create({ data: { locationId, supplierId: supplier.id, reference: "SAMPLE-GRN-001", recordedBy: actorId, invoiceDate: ago(120) } });
    const samples = [
      { sku: "SAMPLE-KURTA", name: "Olive Cotton Kurta", price: 320000n, cost: 180000n, quantity: 12, age: 120 },
      { sku: "SAMPLE-SHAWL", name: "Sand Winter Shawl", price: 260000n, cost: 145000n, quantity: 8, age: 190 },
      { sku: "SAMPLE-WAISTCOAT", name: "Charcoal Waistcoat", price: 540000n, cost: 330000n, quantity: 6, age: 15 },
      { sku: "SAMPLE-LAWN", name: "Cotton Lawn Fabric", price: 85000n, cost: 48000n, quantity: 30, age: 65, fabric: true },
    ];
    const variants = [];
    for (const sample of samples) {
      const article = await tx.article.create({ data: { brandId: brand.id, collectionId: collection.id, categoryId: sample.fabric ? fabric.id : pieces.id,
        name: sample.name, designNumber: sample.sku, retailPricePaisa: sample.price, costPricePaisa: sample.cost } });
      const variant = await tx.variant.create({ data: { sku: sample.sku, articleId: article.id, attributes: {} } });
      const roll = sample.fabric ? await tx.fabricRoll.create({ data: { variantId: variant.id, locationId, reference: "TEST-ROLL" } }) : null;
      const rollId = roll?.id ?? null;
      await tx.barcode.create({ data: { code: sample.sku, source: "OWN", variantId: variant.id, rollId } });
      const line = await tx.purchaseLine.create({ data: { purchaseId: purchase.id, variantId: variant.id, rollId, quantity: sample.quantity, unitCostPaisa: sample.cost } });
      await tx.stockMovement.create({ data: { locationId, actorId, variantId: variant.id, rollId, type: "PURCHASE", quantity: sample.quantity, createdAt: ago(sample.age), referenceId: line.id } });
      variants.push({ ...sample, id: variant.id });
    }
    const [kurta, shawl, waistcoat] = variants;
    await tx.purchaseOrder.create({ data: { locationId, supplierId: supplier.id, reference: "SAMPLE-PO-002",
      lines: { create: { variantId: kurta.id, sku: kurta.sku, quantity: 5 } } } });
    await tx.supplierPayment.create({ data: { id: randomUUID(), locationId, supplierId: supplier.id, actorId, amountPaisa: 200000n, reference: "SAMPLE-BANK-001" } });
    const buyer = await tx.customer.create({ data: { locationId, name: "Ayesha Sample", phone: "+12025550101", city: "Lahore", creditLimitPaisa: 1500000n } });
    const secondBuyer = await tx.customer.create({ data: { locationId, name: "Bilal Sample", phone: "+12025550102", city: "Karachi", creditLimitPaisa: 800000n } });
    for (const [item, tender] of [[kurta, cash], [waistcoat, credit]]) {
      const id = randomUUID(), onCredit = tender.id === credit.id;
      const sale = await tx.sale.create({ data: { id, receiptNumber: `UC-${id.toUpperCase()}`, locationId, cashierId: actorId, shiftId: shift.id,
        customerPhone: buyer.phone, totalPaisa: item.price, discountPaisa: 0n, taxPaisa: 0n, fiscalFeePaisa: 0n,
        lines: { create: { variantId: item.id, description: item.name, quantity: 1, unitPricePaisa: item.price,
          unitCostPaisa: item.cost, discountPaisa: 0n, taxBasisPoints: 0, taxPaisa: 0n } },
        payments: { create: { tenderId: tender.id, amountPaisa: item.price } },
      }, include: { lines: true } });
      await tx.stockMovement.create({ data: { locationId, actorId, variantId: item.id, type: "SALE", quantity: -1, saleLineId: sale.lines[0].id } });
      if (onCredit) await tx.customerCreditEntry.create({ data: { id, customerId: buyer.id, saleId: id, actorId, shiftId: shift.id, kind: "SALE", amountPaisa: item.price } });
    }
    await tx.promotion.create({ data: { locationId, name: "Sample buy 2 get 1", scope: "article",
      target: (await tx.variant.findUniqueOrThrow({ where: { id: shawl.id }, select: { articleId: true } })).articleId,
      kind: "bogo", value: 2n, freeUnits: 1, startsAt: ago(1), endsAt: ago(-30) } });
    const reservationId = randomUUID();
    await tx.layaway.create({ data: { id: reservationId, locationId, customerId: secondBuyer.id, variantId: kurta.id, description: kurta.name,
      quantity: 1, pricePaisa: kurta.price, costPaisa: kurta.cost, taxBasisPoints: 0, totalPaisa: kurta.price, depositPaisa: 100000n } });
    await tx.stockMovement.create({ data: { locationId, actorId, variantId: kurta.id, type: "ADJUSTMENT", quantity: -1, referenceId: reservationId, reason: "Sample bayana reservation" } });
    await tx.cashMovement.create({ data: { shiftId: shift.id, actorId, amountPaisa: 100000n, reason: `Bayana deposit ${reservationId}` } });
    await tx.auditEntry.create({ data: { locationId, actorId, subject: locationId, action: "CLIENT_TEST_SEEDED", detail: {} } });
  }, { isolationLevel: "Serializable", timeout: 20_000 });
} finally { await db.$disconnect(); }

console.log(`Sign in with your existing Owner credentials (${ownerIdentity.username}).`);
if (process.argv.includes("--seed-only")) process.exit(0);
console.log(`Client test POS: http://localhost:${port}/sign-in`);
const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", port], { stdio: "inherit" });
server.on("exit", (code) => { process.exitCode = code ?? 1; });
