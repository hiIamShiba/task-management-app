"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { useLanguage } from "@/messages/provider";

export function Modal({
  id,
  open,
  title,
  appearance = "center",
  onDismiss,
  children,
}: {
  id?: string;
  open: boolean;
  title: string;
  appearance?: "center" | "drawer";
  onDismiss: () => void;
  children: ReactNode;
}) {
  const headingId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      dialog.querySelector<HTMLElement>("[data-initial-focus]")?.focus();
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      id={id}
      ref={dialogRef}
      className={`modal modal--${appearance}`}
      aria-labelledby={headingId}
      onCancel={(event) => {
        event.preventDefault();
        onDismiss();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Tab" || event.defaultPrevented) return;
        const stops = Array.from(
          event.currentTarget.querySelectorAll<HTMLElement>(
            "a[href], button, input, select, textarea, [tabindex]",
          ),
        ).filter(
          (element) =>
            element.tabIndex >= 0 &&
            !element.matches(":disabled") &&
            element.getClientRects().length > 0 &&
            getComputedStyle(element).visibility === "visible",
        );
        const first = stops.at(0);
        const last = stops.at(-1);
        const end = event.shiftKey ? first : last;
        if (end && document.activeElement === end) {
          event.preventDefault();
          (event.shiftKey ? last : first)?.focus();
        }
      }}
    >
      <h2 id={headingId}>{title}</h2>
      {children}
    </dialog>
  );
}

export function DiscardDialog({
  open,
  onDismiss,
  onDiscard,
}: {
  open: boolean;
  onDismiss: () => void;
  onDiscard: () => void;
}) {
  const { t } = useLanguage();
  return (
    <Modal open={open} title={t("task.discardTitle")} onDismiss={onDismiss}>
      <p>{t("task.discardConfirm")}</p>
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
          className="button button--danger"
          onClick={(event) => {
            event.currentTarget.closest("dialog")?.close();
            onDiscard();
          }}
        >
          {t("task.discard")}
        </button>
      </div>
    </Modal>
  );
}
