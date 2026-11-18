"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Account } from "@/contracts/auth";
import { useLanguage } from "@/messages/provider";
import { AccountField } from "./account-field";
import { sendAccountRequest, useAccountRequest } from "./account-request";

export function ProfileForm({ user }: { user: Account }) {
  const { t } = useLanguage();
  const router = useRouter();
  const { pending, run, message, fields } = useAccountRequest();
  const [draft, setDraft] = useState(user);
  const [saved, setSaved] = useState(false);
  return (
    <form
      className="account-form profile-form"
      method="post"
      onSubmit={(event) => {
        event.preventDefault();
        setSaved(false);
        void run(
          async () => {
            const { display_name, timezone, locale, version } = draft;
            const response = await sendAccountRequest(
              "me",
              { display_name, timezone, locale },
              version,
            );
            setDraft(await response.json());
            setSaved(true);
            router.refresh();
          },
          () =>
            window.location.replace(
              "/login?returnTo=%2Fapp%2Fsettings%2Fprofile&expired=1",
            ),
        );
      }}
    >
      <div className="field">
        <label htmlFor="profile-email">{t("auth.email")}</label>
        <input id="profile-email" type="email" value={user.email} readOnly />
      </div>
      <AccountField
        name="display_name"
        label={t("profile.displayName")}
        autoComplete="nickname"
        errors={fields}
        value={draft.display_name}
        onChange={(event) => {
          setDraft({ ...draft, display_name: event.target.value });
          setSaved(false);
        }}
        disabled={pending}
        required
      />
      <div className="field">
        <label htmlFor="profile-locale">{t("nav.language")}</label>
        <select
          id="profile-locale"
          name="locale"
          value={draft.locale}
          onChange={(event) => {
            setDraft({
              ...draft,
              locale: event.target.value === "en" ? "en" : "vi",
            });
            setSaved(false);
          }}
          disabled={pending}
        >
          <option value="vi" lang="vi">
            Tiếng Việt
          </option>
          <option value="en" lang="en">
            English
          </option>
        </select>
      </div>
      <AccountField
        name="timezone"
        label={t("profile.timezone")}
        hint={t("profile.timezoneHint")}
        errors={fields}
        value={draft.timezone}
        onChange={(event) => {
          setDraft({ ...draft, timezone: event.target.value });
          setSaved(false);
        }}
        autoCapitalize="none"
        spellCheck={false}
        disabled={pending}
        required
      />
      {message ? (
        <p className="account-error" role="alert">
          {message}
        </p>
      ) : null}
      <div className="profile-actions">
        <button
          className="button button--primary"
          type="submit"
          disabled={pending}
        >
          {t("common.save")}
        </button>
        <p className="account-progress" role="status">
          {pending ? t("auth.pending") : saved ? t("profile.saved") : null}
        </p>
      </div>
    </form>
  );
}
