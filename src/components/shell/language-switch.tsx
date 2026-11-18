"use client";

import { useFormStatus } from "react-dom";
import { setLanguage } from "@/app/language-action";
import { locales } from "@/messages/locale";
import { useLanguage } from "@/messages/provider";

const endonyms = { vi: "Tiếng Việt", en: "English" };

function LanguageOptions() {
  const { locale } = useLanguage();
  const { pending } = useFormStatus();
  return (
    <>
      {locales.map((option) => (
        <button
          key={option}
          type="submit"
          name="locale"
          value={option}
          lang={option}
          aria-pressed={locale === option}
          aria-disabled={pending}
          onClick={(event) => {
            if (pending) event.preventDefault();
          }}
        >
          {endonyms[option]}
        </button>
      ))}
    </>
  );
}

export function LanguageSwitch() {
  const { t } = useLanguage();
  return (
    <form
      className="language-switch"
      action={setLanguage}
      aria-label={t("nav.language")}
    >
      <LanguageOptions />
    </form>
  );
}
