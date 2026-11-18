"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { MessageKey, Messages } from "./catalog";
import { formatMessage, type MessageParams } from "./format";
import type { Locale } from "./locale";

const Language = createContext<{ locale: Locale; messages: Messages } | null>(
  null,
);

export function LanguageProvider({
  locale,
  messages,
  children,
}: {
  locale: Locale;
  messages: Messages;
  children: ReactNode;
}) {
  return <Language value={{ locale, messages }}>{children}</Language>;
}

export function useLanguage() {
  const value = useContext(Language);
  if (!value) throw new Error("LanguageProvider is required");

  return {
    locale: value.locale,
    t: (key: MessageKey, params?: MessageParams) =>
      formatMessage(value.messages, value.locale, key, params),
  };
}
