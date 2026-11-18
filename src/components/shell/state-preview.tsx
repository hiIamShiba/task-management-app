"use client";

import { useRef, useState } from "react";
import type { MessageKey } from "@/messages/catalog";
import { useLanguage } from "@/messages/provider";
import { Feedback, Field, type ViewFeedback } from "./feedback";

const examples = {
  empty: "shell.stateEmpty",
  loading: "common.loading",
  error: "shell.stateRetry",
  conflict: "shell.stateConflict",
  session: "shell.stateSession",
} as const satisfies Record<ViewFeedback["kind"], MessageKey>;

export function StatePreview() {
  const { t } = useLanguage();
  const [state, setState] = useState<keyof typeof examples>("empty");
  const select = useRef<HTMLSelectElement>(null);

  function reset() {
    setState("empty");
    select.current?.focus();
  }

  const feedback = {
    empty: { kind: "empty", message: "empty.inbox" },
    loading: { kind: "loading" },
    error: { kind: "error", recover: reset },
    conflict: { kind: "conflict", recover: reset },
    session: { kind: "session" },
  } satisfies Record<ViewFeedback["kind"], ViewFeedback>;

  return (
    <div className="state-preview">
      <p className="muted">{t("shell.statePrompt")}</p>
      <Field label={t("shell.stateLabel")}>
        {(props) => (
          <select
            {...props}
            ref={select}
            value={state}
            onChange={(event) =>
              setState(event.target.value as keyof typeof examples)
            }
          >
            {Object.entries(examples).map(([value, label]) => (
              <option key={value} value={value}>
                {t(label)}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Feedback state={feedback[state]} />
      {state === "session" && (
        <button type="button" className="button" onClick={reset}>
          {t("shell.resetExample")}
        </button>
      )}
    </div>
  );
}
