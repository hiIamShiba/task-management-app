"use server";

import { cookies } from "next/headers";
import { isLocale, localeCookie } from "@/messages/locale";

export async function setLanguage(formData: FormData) {
  const locale = formData.get("locale");
  if (!isLocale(locale)) return;

  (await cookies()).set(localeCookie, locale, {
    httpOnly: true,
    path: "/",
    sameSite: "lax",
    secure:
      process.env.APP_ORIGIN?.startsWith("https:") ??
      process.env.NODE_ENV === "production",
    maxAge: 365 * 24 * 60 * 60,
  });
}
