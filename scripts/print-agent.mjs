import { spawn } from "node:child_process";
import { timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { appendFile, mkdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";

const maximumRows = 3000;
const maximumWidth = 576;
const bodyLimit = Math.ceil(maximumRows * maximumWidth / 8 * 4 / 3) + 2048;
const drawerPulse = Buffer.from([0x1b, 0x70, 0, 25, 250]);

export function encodeJob(job) {
  if (typeof job?.receipt !== "string" || !/^[A-Z0-9-]{10,110}$/.test(job.receipt)) throw new Error("Invalid receipt reference.");
  if (job.type === "drawer") return drawerPulse;
  if (job.type !== "receipt" || !Number.isInteger(job.width) || job.width < 8 || job.width > maximumWidth || job.width % 8 ||
      !Number.isInteger(job.height) || job.height < 1 || job.height > maximumRows || typeof job.raster !== "string" ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(job.raster)) throw new Error("Invalid receipt image.");
  const raster = Buffer.from(job.raster, "base64");
  const bytes = job.width / 8;
  if (raster.length !== bytes * job.height) throw new Error("Incorrect receipt image size.");
  return Buffer.concat([Buffer.from([0x1b, 0x40, 0x1d, 0x76, 0x30, 0, bytes, 0, job.height & 255, job.height >> 8]), raster, Buffer.from([10, 10, 10])]);
}

export function createPrintAgent({ origins, token, print, pulses = new Map(), rememberPulse = async () => {} }) {
  const expected = Buffer.from(`Bearer ${token}`);
  let tail = Promise.resolve();
  return createServer(async (request, response) => {
    response.setHeader("Cache-Control", "no-store");
    const reply = (status) => { response.writeHead(status); response.end(); };
    const origin = request.headers.origin;
    if (request.url !== "/job" || !origins.includes(origin)) return reply(403);
    response.setHeader("Access-Control-Allow-Origin", origin);
    response.setHeader("Vary", "Origin");
    if (request.method === "OPTIONS") {
      response.setHeader("Access-Control-Allow-Methods", "POST");
      response.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
      response.setHeader("Access-Control-Allow-Private-Network", "true");
      return reply(204);
    }
    if (request.method !== "POST") return reply(405);
    const supplied = Buffer.from(request.headers.authorization ?? "");
    if (supplied.length !== expected.length || !timingSafeEqual(expected, supplied)) return reply(401);
    let job, output;
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of request) {
        size += chunk.length;
        if (size > bodyLimit) return reply(413);
        chunks.push(chunk);
      }
      job = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      output = encodeJob(job);
    } catch { return reply(400); }

    const operation = tail.then(async () => {
      if (job.type === "drawer") {
        const now = Date.now();
        for (const [id, entry] of pulses) if (now - entry.time > 24 * 3_600_000) pulses.delete(id);
        const existing = pulses.get(job.receipt);
        if (existing?.sent) return;
        if (existing) throw new Error("The previous drawer pulse could not be confirmed.");
        // Record before spooling: an uncertain printer result must not pulse twice.
        const entry = { time: now, sent: false };
        await rememberPulse(job.receipt, now, false);
        pulses.set(job.receipt, entry);
        await print(output);
        entry.sent = true;
        await rememberPulse(job.receipt, now, true);
        return;
      }
      await print(output);
    });
    tail = operation.catch(() => {});
    try { await operation; reply(204); }
    catch { reply(503); }
  });
}

function windowsSpool(printer, bytes) {
  return new Promise((resolve, reject) => {
    const script = fileURLToPath(new URL("./print-raw.ps1", import.meta.url));
    const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-File", script], {
      env: { ...process.env, POS_SPOOL_TARGET: printer }, windowsHide: true, stdio: ["pipe", "ignore", "ignore"],
    });
    const timer = setTimeout(() => child.kill(), 15_000);
    child.once("error", (error) => { clearTimeout(timer); reject(error); });
    child.once("close", (code) => { clearTimeout(timer); code === 0 ? resolve() : reject(new Error("Windows spool failed.")); });
    child.stdin.on("error", reject);
    child.stdin.end(bytes.toString("base64"));
  });
}

if (process.argv[1] && resolve(fileURLToPath(import.meta.url)).toLowerCase() === resolve(process.argv[1]).toLowerCase()) {
  const token = process.env.POS_PRINT_AGENT_TOKEN ?? "";
  const printer = process.env.POS_PRINT_AGENT_PRINTER?.trim();
  const origins = (process.env.POS_PRINT_AGENT_ORIGINS ?? "").split(",").map((value) => value.trim()).filter(Boolean);
  const port = Number(process.env.POS_PRINT_AGENT_PORT ?? 4178);
  if (process.platform !== "win32" || !printer || !/^[a-f0-9]{64}$/i.test(token) || !origins.length ||
      !Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("Configure a Windows printer, permitted POS origins, agent token and loopback port.");
  const directory = resolve(".pos-print-agent");
  await mkdir(directory, { recursive: true });
  const history = resolve(directory, "drawer.ndjson");
  const stored = await readFile(history, "utf8").catch((error) => { if (error.code === "ENOENT") return ""; throw error; });
  const pulses = new Map();
  for (const line of stored.split("\n").filter(Boolean)) {
    const [receipt, time, sent] = JSON.parse(line);
    if (Date.now() - time < 24 * 3_600_000) pulses.set(receipt, { time, sent });
  }
  const rememberPulse = (receipt, time, sent) => appendFile(history, `${JSON.stringify([receipt, time, sent])}\n`, { flush: true });
  createPrintAgent({ origins, token, print: (bytes) => windowsSpool(printer, bytes), pulses, rememberPulse }).listen(port, "127.0.0.1", () => {
    console.log(`POS print agent listening on 127.0.0.1:${port}`);
  });
}
