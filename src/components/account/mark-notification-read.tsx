"use client";

import { useState } from "react";
import { useLanguage } from "@/messages/provider";
import { useLoginRedirect } from "@/components/tasks/use-login-redirect";
import { sendApiRequest, useApiRequest } from "./account-request";

export function MarkNotificationRead({
  id,
  read,
}: {
  id: string;
  read: boolean;
}) {
  const { t } = useLanguage();
  const goToLogin = useLoginRedirect();
  const request = useApiRequest();
  const [marked, setMarked] = useState(false);
  if (read) return <span className="muted">{t("notifications.read")}</span>;
  return (
    <div>
      <button
        type="button"
        className="button"
        aria-disabled={marked || request.pending}
        onClick={() => {
          if (marked) return;
          void request.run(async () => {
            await sendApiRequest(`notifications/${id}`, "PATCH", {
              read: true,
            });
            setMarked(true);
          }, goToLogin);
        }}
      >
        {marked ? t("notifications.read") : t("notifications.markRead")}
      </button>
      {request.message && (
        <p className="account-error" role="alert">
          {request.message}
        </p>
      )}
    </div>
  );
}
