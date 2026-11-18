"use client";

import Link from "next/link";
import { useState } from "react";
import { useLanguage } from "@/messages/provider";
import { AccountField } from "./account-field";
import { sendAccountRequest, useAccountRequest } from "./account-request";

export function ResetRequestForm() {
  const { t } = useLanguage();
  const { run, pending, message, fields } = useAccountRequest();
  const [received, setReceived] = useState(false);

  if (received) {
    return (
      <div className="account-form">
        <p
          role="status"
          tabIndex={-1}
          ref={(node) => {
            node?.focus();
          }}
        >
          {t("auth.resetRequestReceived")}
        </p>
        <p>{t("auth.resetFollowUp")}</p>
        <Link href="/login">{t("auth.login")}</Link>
      </div>
    );
  }

  return (
    <form
      className="account-form"
      method="post"
      onSubmit={(event) => {
        event.preventDefault();
        const email = new FormData(event.currentTarget).get("email");
        void run(async () => {
          await sendAccountRequest("auth/password-reset/request", { email });
          setReceived(true);
        });
      }}
    >
      <AccountField
        name="email"
        type="email"
        label={t("auth.email")}
        autoComplete="email"
        autoCapitalize="none"
        inputMode="email"
        spellCheck={false}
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
        {t("auth.sendReset")}
      </button>
      <p className="account-progress" role="status">
        {pending ? t("auth.pending") : null}
      </p>
      <Link href="/login">{t("auth.login")}</Link>
    </form>
  );
}
