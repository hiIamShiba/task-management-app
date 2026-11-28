import baseline from "../../docs/pre-development/bilingual-content.json" with { type: "json" };
import auth from "./auth.json" with { type: "json" };
import shell from "./shell.json" with { type: "json" };
import taskCreate from "./task-create.json" with { type: "json" };
import tasks from "./tasks.json" with { type: "json" };
import notifications from "./notifications.json" with { type: "json" };
import { type Locale } from "./locale.ts";

export const catalogs = {
  en: {
    ...baseline.en,
    ...shell.en,
    ...auth.en,
    ...tasks.en,
    ...taskCreate.en,
    ...notifications.en,
  },
  vi: {
    ...baseline.vi,
    ...shell.vi,
    ...auth.vi,
    ...tasks.vi,
    ...taskCreate.vi,
    ...notifications.vi,
  },
} satisfies Record<Locale, Record<string, string>>;

export type MessageKey = keyof typeof catalogs.en;
export type Messages = Readonly<Record<MessageKey, string>>;
