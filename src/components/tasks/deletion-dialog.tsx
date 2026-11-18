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
import { useLanguage } from "@/messages/provider";
import { useLoginRedirect } from "./use-login-redirect";

type Confirmation = { count: number; version: number };

export function DeletionDialog({
  kind,
  id,
  onDismiss,
  onDeleted,
}: {
  kind: "list" | "task";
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
  const path = kind === "list" ? `lists/${id}` : `tasks/${id}`;

  useEffect(() => {
    if (changed && confirmed && !pending) cancelButton.current?.focus();
  }, [changed, confirmed, pending]);

  async function readConfirmation() {
    const response = await sendApiRequest(path);
    const data: unknown = await response.json();
    if (kind === "list") {
      const list = countedListSchema.parse(data);
      setConfirmed({ count: list.task_count, version: list.version });
    } else {
      const details = taskDetailsSchema.parse(data);
      setConfirmed({
        count: details.task_count,
        version: details.task.version,
      });
    }
  }

  function reload() {
    return run(readConfirmation, goToLogin);
  }

  return (
    <Modal
      open
      title={t(kind === "list" ? "list.deleteTitle" : "task.deleteTitle")}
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
            kind === "list"
              ? "list.deleteWarningCurrent"
              : "task.deleteWarning",
            { count: confirmed.count },
          )}{" "}
          {t("list.irreversible")}
        </p>
      )}
      {changed && confirmed && (
        <p role="status">
          {t(kind === "list" ? "list.changed" : "task.deleteChanged")}
        </p>
      )}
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
            {t(
              pending
                ? "common.deleting"
                : kind === "list"
                  ? "list.delete"
                  : "task.delete",
            )}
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
