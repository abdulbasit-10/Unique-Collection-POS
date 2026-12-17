import type { Metadata } from "next";
import { cookies } from "next/headers";
import { LanguageProvider } from "../features/presentation/language";
import { languageCookie, readLanguage } from "../features/presentation/messages";
import "./globals.css";
import "./presentation.css";

export const metadata: Metadata = {
  title: "Unique Collection POS",
  description: "Unique Collection retail point of sale",
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const language = readLanguage((await cookies()).get(languageCookie)?.value);
  return <html lang={language === "ur" ? "ur-PK" : "en-PK"} dir={language === "ur" ? "rtl" : "ltr"}>
    <body><LanguageProvider language={language}>{children}</LanguageProvider></body>
  </html>;
}
