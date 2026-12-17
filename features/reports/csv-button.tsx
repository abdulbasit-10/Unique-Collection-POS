"use client";

import { Text, useTranslation } from "../presentation/language";

export function CsvButton({ filename, headings, rows }: { filename: string; headings: string[]; rows: (string | number)[][] }) {
  const t = useTranslation();
  function download() {
    const csv = [headings.map(t), ...rows].map((row) => row.map((value) => {
      let cell = String(value);
      if (typeof value === "string" && /^[\s\uFEFF]*[=+\-@\t\r\n]/.test(cell)) cell = "'" + cell;
      return '"' + cell.replaceAll('"', '""') + '"';
    }).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  }
  return <button className="secondary no-print" onClick={download}><Text>Export CSV</Text></button>;
}
