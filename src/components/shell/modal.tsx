"use client";

import {
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  type ReactNode,
  type RefObject,
} from "react";
import { useLanguage } from "@/messages/provider";

function isBackdropPoint(
  dialog: HTMLDialogElement,
  clientX: number,
  clientY: number,
) {
  const rect = dialog.getBoundingClientRect();
  return (
    clientX < rect.left ||
    clientX > rect.right ||
    clientY < rect.top ||
    clientY > rect.bottom
  );
}

export function Modal({
  id,
  open,
  title,
  appearance = "center",
  busy,
  onOpen,
  onDismiss,
  returnFocusRef,
  children,
}: {
  id?: string;
  open: boolean;
  title: string;
  appearance?: "center" | "drawer" | "editor";
  busy?: boolean;
  onOpen?: () => void;
  onDismiss: () => void;
  returnFocusRef?: RefObject<HTMLElement | null>;
  children: ReactNode;
}) {
  const headingId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pointerDownOnBackdrop = useRef(false);
  const notifyOpen = useEffectEvent(() => onOpen?.());

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !open) return;
    const trigger = returnFocusRef?.current ?? document.activeElement;
    dialog.showModal();
    dialog.querySelector<HTMLElement>("[data-initial-focus]")?.focus();
    notifyOpen();
    return () => {
      if (!dialog.open) return;
      dialog.close();
      if (trigger instanceof HTMLElement && trigger.isConnected)
        trigger.focus();
    };
  }, [open, returnFocusRef]);

  return (
    <dialog
      id={id}
      ref={dialogRef}
      className={`modal modal--${appearance}`}
      aria-labelledby={headingId}
      aria-busy={busy || undefined}
      onCancel={(event) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        onDismiss();
      }}
      onPointerDown={(event) => {
        pointerDownOnBackdrop.current =
          event.target === event.currentTarget &&
          isBackdropPoint(event.currentTarget, event.clientX, event.clientY);
      }}
      onClick={(event) => {
        const startedOnBackdrop = pointerDownOnBackdrop.current;
        pointerDownOnBackdrop.current = false;
        if (!startedOnBackdrop || busy || event.target !== event.currentTarget)
          return;
        if (isBackdropPoint(event.currentTarget, event.clientX, event.clientY))
          onDismiss();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Tab" || event.defaultPrevented) return;
        if ((event.target as Element).closest("dialog") !== event.currentTarget)
          return;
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
      <h2
        id={headingId}
        tabIndex={-1}
        data-initial-focus={appearance === "editor" ? "" : undefined}
      >
        {title}
      </h2>
      {children}
    </dialog>
  );
}

export function DiscardDialog({
  open,
  onDismiss,
  onDiscard,
  draft,
}: {
  draft?: boolean;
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
          {t(draft ? "task.keepEditing" : "common.cancel")}
        </button>
        <button
          type="button"
          className="button button--danger"
          onClick={(event) => {
            event.currentTarget.closest("dialog")?.close();
            onDiscard();
          }}
        >
          {t(draft ? "task.discardDraft" : "task.discard")}
        </button>
      </div>
    </Modal>
  );
}
