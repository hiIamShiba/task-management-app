"use client";

import { useLanguage } from "@/messages/provider";
import { sendAccountRequest, useAccountRequest } from "./account-request";

export function LogoutButton() {
  const { t } = useLanguage();
  const { pending, run, message } = useAccountRequest();
  return (
    <div className="workspace-logout">
      <button
        type="button"
        className="button"
        disabled={pending}
        onClick={() => {
          void run(
            async () => {
              await sendAccountRequest("auth/logout");
              window.location.replace("/login");
            },
            () => window.location.replace("/login?expired=1"),
          );
        }}
      >
        {t("auth.logout")}
      </button>
      {message ? (
        <p className="account-error" role="alert">
          {message}
        </p>
      ) : null}
    </div>
  );
}
