"use client";

import { useState } from "react";
import {
  notificationPreferencesSchema,
  type NotificationPreferences,
} from "@/contracts/notifications";
import { useLoginRedirect } from "@/components/tasks/use-login-redirect";
import { useLanguage } from "@/messages/provider";
import { sendApiRequest, useApiRequest } from "./account-request";

const fields = [
  "daily_summary_enabled",
  "daily_summary_push_enabled",
  "daily_summary_local_time",
] as const;
const path = "notification-preferences";

export function NotificationPreferencesForm({
  preferences,
}: {
  preferences: NotificationPreferences;
}) {
  const { t } = useLanguage();
  const goToLogin = useLoginRedirect();
  const request = useApiRequest();
  const [base, setBase] = useState(preferences);
  const [draft, setDraft] = useState(preferences);
  const [saved, setSaved] = useState(false);
  const edited = fields.filter((field) => draft[field] !== base[field]);
  const patch = Object.fromEntries(
    edited.map((field) => [field, draft[field]]),
  );
  const conflict = request.code === "VERSION_CONFLICT";

  function edit<K extends (typeof fields)[number]>(
    field: K,
    value: NotificationPreferences[K],
  ) {
    setDraft({ ...draft, [field]: value });
    setSaved(false);
  }

  return (
    <form
      className="account-form profile-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (!edited.length || conflict) return;
        void request.run(async () => {
          const response = await sendApiRequest(
            path,
            "PATCH",
            patch,
            base.version,
          );
          const current = notificationPreferencesSchema.parse(
            await response.json(),
          );
          setBase(current);
          setDraft(current);
          setSaved(true);
        }, goToLogin);
      }}
    >
      <h2 className="summary-heading">{t("summary.title")}</h2>
      <fieldset className="summary-preferences" disabled={request.pending}>
        <label>
          <input
            type="checkbox"
            checked={draft.daily_summary_enabled}
            onChange={(event) =>
              edit("daily_summary_enabled", event.target.checked)
            }
          />
          {t("summary.inApp")}
        </label>
        <label>
          <input
            type="checkbox"
            checked={draft.daily_summary_push_enabled}
            onChange={(event) =>
              edit("daily_summary_push_enabled", event.target.checked)
            }
          />
          {t("summary.sendPush")}
        </label>
        <div className="field">
          <label htmlFor="summary-time">{t("summary.time")}</label>
          <input
            id="summary-time"
            type="time"
            value={draft.daily_summary_local_time}
            onChange={(event) =>
              edit("daily_summary_local_time", event.target.value)
            }
            aria-describedby="summary-zone"
            required
          />
          <small id="summary-zone">
            {t("summary.timezone", { timezone: base.timezone })}
          </small>
        </div>
      </fieldset>
      {request.message && (
        <p className="account-error" role="alert">
          {request.message}
        </p>
      )}
      {conflict && (
        <button
          type="button"
          className="button"
          disabled={request.pending}
          onClick={() =>
            void request.run(async () => {
              const current = notificationPreferencesSchema.parse(
                await (await sendApiRequest(path)).json(),
              );
              setBase(current);
              setDraft({ ...current, ...patch });
            }, goToLogin)
          }
        >
          {t("common.reload")}
        </button>
      )}
      <div className="profile-actions">
        <button
          type="submit"
          className="button button--primary"
          disabled={request.pending || conflict || !edited.length}
        >
          {t("common.save")}
        </button>
        <p className="account-progress" role="status">
          {request.pending
            ? t("common.saving")
            : saved
              ? t("notifications.saved")
              : null}
        </p>
      </div>
    </form>
  );
}
