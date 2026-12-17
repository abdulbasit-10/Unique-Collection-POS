"use client";

import { Text } from "../presentation/language";
import { useEffect, useRef } from "react";
import JsBarcode from "jsbarcode";
import { printReceipt, type PrintAgent } from "../../public/offline-counter/print-client.js";

export function BarcodeImage({ value }: { value: string }) {
  const svg = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (svg.current) JsBarcode(svg.current, value, {
      format: "CODE128", displayValue: false, width: 2, height: 40, margin: 20,
    });
  }, [value]);
  return <svg ref={svg} role="img" aria-label={`Code 128: ${value}`} />;
}

export function PrintButton({ agent, receipt }: { agent?: PrintAgent | null; receipt?: string } = {}) {
  return <button className="secondary no-print" onClick={async () => {
    if (!receipt || !await printReceipt(agent, receipt, document.querySelector(".receipt-print"))) window.print();
  }}><Text>Print</Text></button>;
}

export function PrintOnCompletion({ agent, receipt }: { agent?: PrintAgent | null; receipt: string }) {
  const printed = useRef(false);
  useEffect(() => {
    let cancelled = false;
    void document.fonts.ready.then(() => requestAnimationFrame(() => requestAnimationFrame(async () => {
      if (cancelled || printed.current) return;
      printed.current = true;
      if (!await printReceipt(agent, receipt, document.querySelector(".receipt-print"))) window.print();
    })));
    return () => { cancelled = true; };
  }, [agent, receipt]);
  return null;
}

export function UrduPrintText({ text }: { text: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const image = canvas.current;
    const context = image?.getContext("2d");
    if (!image || !context) return;
    const font = '15px "Noto Naskh Arabic", "Segoe UI", Arial, sans-serif';
    context.font = font;
    const width = Math.ceil(context.measureText(text).width) + 4;
    const scale = 3;
    image.width = width * scale;
    image.height = 25 * scale;
    image.style.width = `${width}px`;
    image.style.height = "25px";
    context.scale(scale, scale);
    context.font = font;
    context.direction = "rtl";
    context.textAlign = "right";
    context.fillText(text, width - 2, 18);
  }, [text]);
  return <canvas ref={canvas} className="urdu-print-text" role="img" aria-label={text} lang="ur" dir="rtl" />;
}
