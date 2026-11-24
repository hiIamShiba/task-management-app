"use client";

import { Modal } from "@/components/shell/modal";
import { useLanguage } from "@/messages/provider";

export function TaskCompletionDialog({
  onDismiss,
  onComplete,
}: {
  onDismiss: () => void;
  onComplete: () => void;
}) {
  const { t } = useLanguage();
  return (
    <Modal open title={t("task.completeSubtreeTitle")} onDismiss={onDismiss}>
      <p>{t("task.completeChildren")}</p>
      <div className="actions">
        <button
          type="button"
          className="button"
          data-initial-focus
          onClick={onDismiss}
        >
          {t("common.cancel")}
        </button>
        <button
          type="button"
          className="button button--primary"
          onClick={onComplete}
        >
          {t("task.complete")}
        </button>
      </div>
    </Modal>
  );
}
