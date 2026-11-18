import type { MessageKey, Messages } from "./catalog";
import type { Locale } from "./locale";

export type MessageParams = Readonly<Record<string, string | number | boolean>>;

const languageTags = { vi: "vi-VN", en: "en-US" } satisfies Record<
  Locale,
  string
>;

export function formatMessage(
  messages: Messages,
  locale: Locale,
  key: MessageKey,
  params: MessageParams = {},
): string {
  return messages[key].replace(/\{(\w+)\}/g, (_, name: string) => {
    if (!Object.hasOwn(params, name)) {
      throw new Error(`Missing translation parameter ${name} for ${key}`);
    }
    const value = params[name];
    return typeof value === "number"
      ? new Intl.NumberFormat(languageTags[locale]).format(value)
      : String(value);
  });
}

export function formatCalendarDate(locale: Locale, date: string): string {
  // A date-only value denotes a calendar day, independent of the viewer's zone.
  return new Intl.DateTimeFormat(languageTags[locale], {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}

export function formatDateTime(
  locale: Locale,
  instant: Date,
  timeZone: string,
): string {
  return new Intl.DateTimeFormat(languageTags[locale], {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone,
  }).format(instant);
}
