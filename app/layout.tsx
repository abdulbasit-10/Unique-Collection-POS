import type { Metadata } from "next";
import "./globals.css";
import "./presentation.css";

export const metadata: Metadata = {
  title: "Unique Collection POS",
  description: "Unique Collection retail point of sale",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en-PK"><body>{children}</body></html>;
}
