import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { localeCookie, resolveLocale, type Locale } from "@/messages/locale";

export const getRequestLocale = cache(async (accountLocale?: Locale) => {
  const cookie = (await cookies()).get(localeCookie);
  return resolveLocale(cookie?.value, accountLocale);
});
