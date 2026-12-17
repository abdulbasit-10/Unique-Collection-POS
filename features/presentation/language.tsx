"use client";

import { createContext, useContext } from "react";
import { setLanguage } from "./language-action";
import { type Language, translate } from "./messages";

const Context = createContext<Language>("en");

export function LanguageProvider({ language, children }: { language: Language; children: React.ReactNode }) {
  return <Context.Provider value={language}>{children}</Context.Provider>;
}

export function useTranslation() {
  const language = useContext(Context);
  return (text: string) => translate(language, text);
}

export function Text({ children }: { children: string }) {
  return useTranslation()(children);
}

export function LanguageToggle() {
  const language = useContext(Context);
  return <form action={setLanguage} className="language-toggle no-print">
    <button name="language" value={language === "en" ? "ur" : "en"} lang={language === "en" ? "ur" : "en"}>
      {language === "en" ? "اردو" : "English"}
    </button>
  </form>;
}
