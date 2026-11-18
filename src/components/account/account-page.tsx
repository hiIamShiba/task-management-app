import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Icon } from "@/components/shell/icon";
import { LanguageSwitch } from "@/components/shell/language-switch";
import { catalogs, type MessageKey } from "@/messages/catalog";
import { getPageSession, safeReturnPath } from "@/server/auth/page-session";
import { getRequestLocale } from "@/server/locale";
import { AccountForm } from "./account-form";

export async function accountTitle(key: MessageKey): Promise<Metadata> {
  return { title: catalogs[await getRequestLocale()][key] };
}

export async function AccountPage({
  mode,
  returnTo: target,
  expired,
}: {
  mode: "login" | "register";
  returnTo: unknown;
  expired?: boolean;
}) {
  const returnTo = safeReturnPath(target);
  if (await getPageSession()) redirect(returnTo);
  const copy = catalogs[await getRequestLocale()];
  return (
    <div className="account-layout">
      <a className="skip-link" href="#main-content">
        {copy["a11y.skipContent"]}
      </a>
      <header className="shell-header account-header">
        <div className="brand">
          <span className="brand-mark">
            <Icon name="brand" />
          </span>
          {copy["app.name"]}
        </div>
        <LanguageSwitch />
      </header>
      <main className="account-panel" id="main-content" tabIndex={-1}>
        <h1>{copy[mode === "login" ? "auth.login" : "auth.register"]}</h1>
        <AccountForm mode={mode} returnTo={returnTo} expired={expired} />
      </main>
    </div>
  );
}
