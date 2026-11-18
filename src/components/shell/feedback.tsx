"use client";

import { useId, type ReactNode } from "react";
import { useLanguage } from "@/messages/provider";
import { type MessageKey } from "@/messages/catalog";
import { Icon } from "./icon";

export type ViewFeedback =
  | { kind: "loading" }
  | { kind: "empty"; message: MessageKey }
  | { kind: "error" | "conflict"; recover: () => void }
  | { kind: "session"; recover?: () => void };

const recoveryCopy = {
  error: ["error.generic", "common.retry"],
  conflict: ["error.versionConflict", "common.reload"],
  session: ["auth.sessionExpired", "auth.login"],
} as const;

export function Feedback({ state }: { state: ViewFeedback }) {
  const { t } = useLanguage();
  if (state.kind === "loading") {
    return (
      <p className="feedback" role="status">
        <span className="loading-indicator" aria-hidden="true" />
        {t("common.loading")}
      </p>
    );
  }
  if (state.kind === "empty") {
    return (
      <p className="feedback" role="status">
        {t(state.message)}
      </p>
    );
  }

  const [message, label] = recoveryCopy[state.kind];

  return (
    <div className="feedback feedback--error">
      <p role="alert">
        <Icon name="info" />
        {t(message)}
      </p>
      {state.recover && (
        <button type="button" className="button" onClick={state.recover}>
          {t(label)}
        </button>
      )}
    </div>
  );
}

export function Field({
  label,
  error,
  children,
}: {
  label: string;
  error?: string;
  children: (props: {
    id: string;
    "aria-invalid": true | undefined;
    "aria-describedby": string | undefined;
  }) => ReactNode;
}) {
  const id = useId();
  const errorId = error ? `${id}-error` : undefined;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children({
        id,
        "aria-invalid": error ? true : undefined,
        "aria-describedby": errorId,
      })}
      {error && (
        <p id={errorId} className="field-error">
          {error}
        </p>
      )}
    </div>
  );
}

export function Toast({
  message,
  onDismiss,
}: {
  message: string;
  onDismiss: () => void;
}) {
  const { t } = useLanguage();
  return (
    <div className="toast-region" data-visible={Boolean(message)}>
      <div
        className="toast-message"
        role={message ? "status" : undefined}
        aria-live="polite"
        aria-atomic="true"
      >
        {message && (
          <>
            <Icon name="completed" />
            {message}
          </>
        )}
      </div>
      {message && (
        <button
          type="button"
          className="icon-button"
          aria-label={t("common.close")}
          onClick={onDismiss}
        >
          <Icon name="close" />
        </button>
      )}
    </div>
  );
}
