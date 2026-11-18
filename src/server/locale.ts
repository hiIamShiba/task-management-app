import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { localeCookie, resolveLocale } from "@/messages/locale";
import { getPageSession } from "./auth/page-session.ts";

export const getRequestLocale = cache(async () => {
  const [jar, session] = await Promise.all([cookies(), getPageSession()]);
  return resolveLocale(jar.get(localeCookie)?.value, session?.user.locale);
});
