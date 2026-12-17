async function submit(agent, body) {
  if (!agent) return false;
  try {
    const response = await fetch(agent.endpoint, {
      method: "POST", credentials: "omit", signal: AbortSignal.timeout(body.type === "receipt" ? 18_000 : 5000),
      headers: { Authorization: `Bearer ${agent.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return response.ok;
  } catch { return false; }
}

export function pulseDrawer(agent, receipt) {
  return submit(agent, { type: "drawer", receipt });
}

function receiptLines(root) {
  const copy = root.cloneNode(true);
  for (const image of copy.querySelectorAll("canvas[aria-label]")) image.replaceWith(` ${image.getAttribute("aria-label")}`);
  return [...copy.querySelectorAll("h2, p, tr")].map((row) => (row.matches("tr") ? [...row.cells].map((cell) => cell.textContent.trim()).join("   ") : row.textContent.trim())).filter(Boolean);
}

async function barcode(root) {
  const svg = root.querySelector("svg[role=img]");
  if (!svg) return null;
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: "image/svg+xml;charset=utf-8" }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  } catch { return null; }
  finally { URL.revokeObjectURL(url); }
}

export async function printReceipt(agent, receipt, root) {
  if (!agent || !root) return false;
  try {
    const width = 576;
    const padding = 15;
    const lineHeight = 32;
    const font = '22px "Noto Naskh Arabic", "Segoe UI", Arial, sans-serif';
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return false;
    context.font = font;
    const wrapped = receiptLines(root).flatMap((line) => {
      const rows = [];
      let next = "";
      for (const word of line.split(/\s+/)) {
        const combined = next ? `${next} ${word}` : word;
        if (next && context.measureText(combined).width > width - padding * 2) { rows.push(next); next = word; }
        else next = combined;
      }
      return [...rows, next];
    });
    const code = await barcode(root);
    const height = wrapped.length * lineHeight + padding * 2 + (code ? 95 : 0);
    if (height > 3000 || !wrapped.length) return false;
    canvas.width = width;
    canvas.height = height;
    context.fillStyle = "#fff";
    context.fillRect(0, 0, width, height);
    context.font = font;
    context.fillStyle = "#000";
    wrapped.forEach((line, index) => {
      const rtl = /^\p{Script=Arabic}/u.test(line);
      context.direction = rtl ? "rtl" : "ltr";
      context.textAlign = rtl ? "right" : "left";
      context.fillText(line, rtl ? width - padding : padding, padding + (index + 1) * lineHeight - 7, width - 2 * padding);
    });
    if (code) context.drawImage(code, padding, wrapped.length * lineHeight + padding, width - 2 * padding, 85);
    const pixels = context.getImageData(0, 0, width, height).data;
    const raster = new Uint8Array(width * height / 8);
    for (let pixel = 0; pixel < width * height; pixel++) if (pixels[pixel * 4] < 128) raster[pixel >> 3] |= 128 >> (pixel & 7);
    let binary = "";
    for (let index = 0; index < raster.length; index += 4096) binary += String.fromCharCode(...raster.subarray(index, index + 4096));
    return submit(agent, { type: "receipt", receipt, width, height, raster: btoa(binary) });
  } catch { return false; }
}
