"use client";

import { useState } from "react";
import Link from "next/link";
import { useLanguage } from "@/messages/provider";
import { discardUnmatchedDraft } from "@/components/tasks/creation-draft";
import { AccountField } from "./account-field";
import { sendAccountRequest, useAccountRequest } from "./account-request";

export function AccountForm({
  mode,
  returnTo,
  expired,
  resetComplete,
}: {
  mode: "login" | "register";
  returnTo: string;
  expired?: boolean;
  resetComplete?: boolean;
}) {
  const { t, locale } = useLanguage();
  const { pending, run, message, fields } = useAccountRequest();
  const [received, setReceived] = useState(false);
  const registering = mode === "register";
  const loginHref = `/login?returnTo=${encodeURIComponent(returnTo)}`;
  if (received) {
    return (
      <div className="account-form">
        <p
          role="status"
          tabIndex={-1}
          ref={(message) => {
            message?.focus();
          }}
        >
          {t("auth.registrationReceived")}
        </p>
        <p>{t("auth.registrationFollowUp")}</p>
        <Link className="button button--primary" href={loginHref}>
          {t("auth.login")}
        </Link>
      </div>
    );
  }
  return (
    <form
      className="account-form"
      method="post"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        void run(async () => {
          const credentials = {
            email: data.get("email"),
            password: data.get("password"),
          };
          if (registering) {
            await sendAccountRequest("auth/register", {
              ...credentials,
              display_name: data.get("display_name"),
              locale,
              timezone: "Asia/Ho_Chi_Minh",
            });
            setReceived(true);
          } else {
            const response = await sendAccountRequest(
              "auth/login",
              credentials,
            );
            const { user } = await response.json();
            discardUnmatchedDraft(user.id, returnTo);
            window.location.replace(returnTo);
          }
        });
      }}
    >
      {expired ? <p role="status">{t("auth.sessionExpired")}</p> : null}
      {resetComplete ? <p role="status">{t("auth.resetComplete")}</p> : null}
      {registering ? (
        <AccountField
          name="display_name"
          label={t("profile.displayName")}
          autoComplete="nickname"
          errors={fields}
          required
        />
      ) : null}
      <AccountField
        name="email"
        label={t("auth.email")}
        type="email"
        autoComplete="email"
        autoCapitalize="none"
        spellCheck={false}
        inputMode="email"
        errors={fields}
        required
      />
      <AccountField
        name="password"
        label={t("auth.password")}
        type="password"
        autoComplete={registering ? "new-password" : "current-password"}
        hint={registering ? t("auth.passwordLength") : undefined}
        errors={fields}
        required
      />
      {!registering ? (
        <Link href="/forgot-password">{t("auth.forgotPassword")}</Link>
      ) : null}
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
        {t(registering ? "auth.register" : "auth.login")}
      </button>
      <p className="account-progress" role="status">
        {pending ? t("auth.pending") : null}
      </p>
      <p>
        {t(registering ? "auth.haveAccount" : "auth.needAccount")}{" "}
        {registering ? (
          <Link href={loginHref}>{t("auth.login")}</Link>
        ) : (
          <Link href={`/register?returnTo=${encodeURIComponent(returnTo)}`}>
            {t("auth.register")}
          </Link>
        )}
      </p>
    </form>
  );
}
