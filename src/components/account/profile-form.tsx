"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useHydrated } from "@/components/shell/use-hydrated";
import { meSchema, type Account } from "@/contracts/auth";
import { useLanguage } from "@/messages/provider";
import { AccountField } from "./account-field";
import {
  ApiRequestError,
  sendApiRequest,
  useAccountRequest,
} from "./account-request";

const profileFields = ["display_name", "timezone", "locale"] as const;
type ProfileField = (typeof profileFields)[number];
const fieldLabels = {
  display_name: "profile.displayName",
  timezone: "profile.timezone",
  locale: "nav.language",
} as const;
const goToLogin = () =>
  window.location.replace(
    "/login?returnTo=%2Fapp%2Fsettings%2Fprofile&expired=1",
  );

export function ProfileForm({ user }: { user: Account }) {
  const { t } = useLanguage();
  const hydrated = useHydrated();
  const router = useRouter();
  const { pending, run, message, fields } = useAccountRequest();
  const [draft, setDraft] = useState(user);
  const [base, setBase] = useState(user);
  const [needsReload, setNeedsReload] = useState(false);
  const [overlaps, setOverlaps] = useState<ProfileField[]>([]);
  const [saved, setSaved] = useState(false);
  const edited = profileFields.filter((key) => draft[key] !== base[key]);
  const patch = Object.fromEntries(edited.map((key) => [key, draft[key]]));

  async function reload() {
    const current = meSchema.parse(await (await sendApiRequest("me")).json());
    if (current.id !== base.id) {
      window.location.reload();
      return;
    }
    setOverlaps(
      edited.filter(
        (key) => current[key] !== base[key] && current[key] !== draft[key],
      ),
    );
    setDraft({ ...current, ...patch });
    setBase(current);
    setNeedsReload(false);
    router.refresh();
  }
  return (
    <form
      className="account-form profile-form"
      method="post"
      inert={!hydrated || undefined}
      aria-busy={!hydrated || undefined}
      aria-disabled={!hydrated || undefined}
      onSubmit={(event) => {
        event.preventDefault();
        if (needsReload || !edited.length) return;
        setSaved(false);
        void run(async () => {
          const response = await sendApiRequest(
            "me",
            "PATCH",
            patch,
            base.version,
          ).catch((error: unknown) => {
            if (
              error instanceof ApiRequestError &&
              error.detail.code === "VERSION_CONFLICT"
            )
              setNeedsReload(true);
            throw error;
          });
          const current = meSchema.parse(await response.json());
          setDraft(current);
          setBase(current);
          setOverlaps([]);
          setSaved(true);
          router.refresh();
        }, goToLogin);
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
        hint={`${t("profile.timezoneHint")} ${t("profile.deadlineTimezoneImpact")}`}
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
      {needsReload && (
        <button
          type="button"
          className="button"
          disabled={pending}
          onClick={() => void run(reload, goToLogin)}
        >
          {t("common.reload")}
        </button>
      )}
      {overlaps.length > 0 && (
        <div role="status">
          {overlaps.map((key) => (
            <p key={key}>
              {t("profile.currentValue", {
                field: t(fieldLabels[key]),
                value: base[key],
              })}
            </p>
          ))}
        </div>
      )}
      <div className="profile-actions">
        <button
          className="button button--primary"
          type="submit"
          disabled={pending || needsReload || !edited.length}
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
