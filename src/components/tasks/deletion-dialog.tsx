"use client";

import { useEffect, useRef, useState } from "react";
import {
  ApiRequestError,
  sendApiRequest,
  useApiRequest,
} from "@/components/account/account-request";
import { Feedback } from "@/components/shell/feedback";
import { Modal } from "@/components/shell/modal";
import { countedListSchema, taskDetailsSchema } from "@/contracts/resources";
import { recurrenceSeriesSchema } from "@/contracts/recurrence";
import type { MessageKey } from "@/messages/catalog";
import { useLanguage } from "@/messages/provider";
import { useLoginRedirect } from "./use-login-redirect";

type Confirmation = { count?: number; version: number; activeSeries?: boolean };
const deletionCopy = {
  list: {
    title: "list.deleteTitle",
    action: "list.delete",
    warning: "list.deleteWarningCurrent",
    changed: "list.changed",
  },
  task: {
    title: "task.deleteTitle",
    action: "task.delete",
    warning: "task.deleteWarning",
    changed: "task.deleteChanged",
  },
  occurrence: {
    title: "repeat.deleteOccurrenceTitle",
    action: "task.deleteOccurrence",
    warning: "task.deleteOccurrenceConfirm",
    changed: "repeat.occurrenceChanged",
  },
  series: {
    title: "repeat.deleteSeriesTitle",
    action: "repeat.deleteSeries",
    warning: "repeat.deleteSeriesConfirm",
    changed: "repeat.seriesChanged",
  },
} satisfies Record<string, Record<string, MessageKey>>;

export function DeletionDialog({
  kind,
  id,
  onDismiss,
  onDeleted,
}: {
  kind: keyof typeof deletionCopy;
  id: string;
  onDismiss: () => void;
  onDeleted: () => void;
}) {
  const { t } = useLanguage();
  const goToLogin = useLoginRedirect();
  const { run, pending, message } = useApiRequest();
  const [confirmed, setConfirmed] = useState<Confirmation>();
  const [changed, setChanged] = useState(false);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const path = `${kind === "list" ? "lists" : kind === "series" ? "recurrence-series" : "tasks"}/${id}`;
  const copy = deletionCopy[kind];

  useEffect(() => {
    if (changed && confirmed && !pending) cancelButton.current?.focus();
  }, [changed, confirmed, pending]);

  async function readConfirmation() {
    const response = await sendApiRequest(path);
    const data: unknown = await response.json();
    if (kind === "list") {
      const list = countedListSchema.parse(data);
      setConfirmed({ count: list.task_count, version: list.version });
    } else if (kind === "series") {
      setConfirmed({ version: recurrenceSeriesSchema.parse(data).version });
    } else {
      const details = taskDetailsSchema.parse(data);
      setConfirmed({
        count: details.task_count,
        version: details.task.version,
        activeSeries: details.recurrence?.active,
      });
    }
  }

  function reload() {
    return run(readConfirmation, goToLogin);
  }

  return (
    <Modal
      open
      title={t(copy.title)}
      busy={pending && Boolean(confirmed)}
      onDismiss={() => {
        if (!pending || !confirmed) onDismiss();
      }}
      onOpen={() => void reload()}
    >
      {pending && !confirmed && <Feedback state={{ kind: "loading" }} />}
      {confirmed && (
        <p>
          {t(
            kind === "occurrence" && !confirmed.activeSeries
              ? "repeat.deleteStoppedOccurrenceConfirm"
              : copy.warning,
            { count: confirmed.count ?? 0 },
          )}{" "}
          {t("list.irreversible")}
        </p>
      )}
      {changed && confirmed && <p role="status">{t(copy.changed)}</p>}
      {message && (
        <p className="account-error" role="alert">
          {message}
        </p>
      )}
      <div className="actions">
        <button
          type="button"
          className="button"
          data-initial-focus
          ref={cancelButton}
          onClick={onDismiss}
          disabled={pending && Boolean(confirmed)}
        >
          {t("common.cancel")}
        </button>
        {confirmed ? (
          <button
            type="button"
            className="button button--danger"
            disabled={pending}
            onClick={() =>
              void run(async () => {
                try {
                  await sendApiRequest(
                    path,
                    "DELETE",
                    undefined,
                    confirmed.version,
                  );
                } catch (error) {
                  if (
                    !(error instanceof ApiRequestError) ||
                    error.detail.code !== "VERSION_CONFLICT"
                  )
                    throw error;
                  setConfirmed(undefined);
                  setChanged(true);
                  await readConfirmation();
                  return;
                }
                onDeleted();
              }, goToLogin)
            }
          >
            {t(pending ? "common.deleting" : copy.action)}
          </button>
        ) : (
          message && (
            <button
              type="button"
              className="button"
              onClick={() => void reload()}
              disabled={pending}
            >
              {t("common.retry")}
            </button>
          )
        )}
      </div>
    </Modal>
  );
}
