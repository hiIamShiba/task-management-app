import baseline from "../../docs/pre-development/bilingual-content.json";
import auth from "./auth.json";
import shell from "./shell.json";
import tasks from "./tasks.json";
import { type Locale } from "./locale";

export const catalogs = {
  en: { ...baseline.en, ...shell.en, ...auth.en, ...tasks.en },
  vi: { ...baseline.vi, ...shell.vi, ...auth.vi, ...tasks.vi },
} satisfies Record<Locale, Record<string, string>>;

export type MessageKey = keyof typeof catalogs.en;
export type Messages = Readonly<Record<MessageKey, string>>;
