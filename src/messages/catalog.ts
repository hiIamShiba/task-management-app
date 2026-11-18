import baseline from "../../docs/pre-development/bilingual-content.json";
import shell from "./shell.json";
import { type Locale } from "./locale";

export const catalogs = {
  en: { ...baseline.en, ...shell.en },
  vi: { ...baseline.vi, ...shell.vi },
} satisfies Record<Locale, Record<string, string>>;

export type MessageKey = keyof typeof catalogs.en;
export type Messages = Readonly<Record<MessageKey, string>>;
