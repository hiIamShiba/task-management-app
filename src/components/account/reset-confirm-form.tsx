"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useLanguage } from "@/messages/provider";
import { AccountField } from "./account-field";
import { sendAccountRequest, useAccountRequest } from "./account-request";

export function ResetConfirmForm() {
  const { t } = useLanguage();
  const [link, setLink] = useState<{ token: string; sequence: number } | null>(
    null,
  );

  useEffect(() => {
    function readLink() {
      const fragment = window.location.hash;
      if (!fragment.startsWith("#token=")) {
        setLink((current) => current ?? { token: "", sequence: 0 });
        return;
      }
      const value = fragment.slice("#token=".length);
      const token = /^[\w-]{43}$/.test(value) ? value : "";
      window.history.replaceState(null, "", window.location.pathname);
      setLink((current) => ({ token, sequence: (current?.sequence ?? 0) + 1 }));
    }
    let active = true;
    queueMicrotask(() => {
      if (active) readLink();
    });
    window.addEventListener("hashchange", readLink);
    return () => {
      active = false;
      window.removeEventListener("hashchange", readLink);
    };
  }, []);

  if (link === null) return <p role="status">{t("auth.pending")}</p>;
  if (!link.token) return <InvalidResetLink />;
  return <ResetPasswordFields key={link.sequence} token={link.token} />;
}

function InvalidResetLink() {
  const { t } = useLanguage();
  return (
    <div className="account-form">
      <p
        role="status"
        tabIndex={-1}
        ref={(node) => {
          node?.focus();
        }}
      >
        {t("auth.resetInvalid")}
      </p>
      <Link className="button button--primary" href="/forgot-password">
        {t("auth.requestNewLink")}
      </Link>
      <Link href="/login">{t("auth.login")}</Link>
    </div>
  );
}

function ResetPasswordFields({ token }: { token: string }) {
  const { t } = useLanguage();
  const { run, pending, fields, message, code } = useAccountRequest();
  if (code === "RESET_LINK_INVALID") return <InvalidResetLink />;

  return (
    <form
      className="account-form"
      method="post"
      onSubmit={(event) => {
        event.preventDefault();
        const password = new FormData(event.currentTarget).get("password");
        void run(async () => {
          await sendAccountRequest("auth/password-reset/confirm", {
            token,
            password,
          });
          window.location.replace("/login?reset=complete");
        });
      }}
    >
      <AccountField
        name="password"
        type="password"
        label={t("auth.newPassword")}
        autoComplete="new-password"
        hint={t("auth.passwordLength")}
        errors={fields}
        required
      />
      {message ? (
        <p className="account-error" role="alert">
          {message}
        </p>
      ) : null}
      <button
        className="button button--primary"
        type="submit"
        disabled={pending}
      >
        {t("auth.resetPassword")}
      </button>
      <p className="account-progress" role="status">
        {pending ? t("auth.pending") : null}
      </p>
      <Link href="/forgot-password">{t("auth.requestNewLink")}</Link>
    </form>
  );
}
