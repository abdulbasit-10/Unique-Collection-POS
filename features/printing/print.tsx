"use client";

import { useEffect, useRef } from "react";
import JsBarcode from "jsbarcode";

export function BarcodeImage({ value }: { value: string }) {
  const svg = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (svg.current) JsBarcode(svg.current, value, {
      format: "CODE128", displayValue: false, width: 2, height: 40, margin: 20,
    });
  }, [value]);
  return <svg ref={svg} role="img" aria-label={`Code 128: ${value}`} />;
}

export function PrintButton() {
  return <button className="secondary no-print" onClick={() => window.print()}>Print</button>;
}
