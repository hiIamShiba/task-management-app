export const locales = ["vi", "en"] as const;
export type Locale = (typeof locales)[number];

export const defaultLocale: Locale = "vi";
export const localeCookie = "task_locale";

export function isLocale(value: unknown): value is Locale {
  return value === "vi" || value === "en";
}

export function resolveLocale(cookie: unknown, accountLocale?: Locale): Locale {
  return accountLocale ?? (isLocale(cookie) ? cookie : defaultLocale);
}
