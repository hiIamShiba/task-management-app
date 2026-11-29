"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import {
  sendApiRequest,
  useApiRequest,
} from "@/components/account/account-request";
import { Icon } from "@/components/shell/icon";
import { DiscardDialog, Modal } from "@/components/shell/modal";
import {
  descriptionFits,
  taskSchema,
  type CountedList,
  type Task,
} from "@/contracts/resources";
import { useLanguage } from "@/messages/provider";
import { taskTitleError } from "./task-copy";
import { TaskFields, type TaskDraft } from "./task-fields";
import { useLoginRedirect } from "./use-login-redirect";

export function TaskCreate({
  restoredDraft,
  onExpired,
  initialListId,
  initialDate,
  timezone,
  lists,
  upcoming,
  onClose,
  onCreated,
}: {
  restoredDraft?: TaskDraft;
  onExpired: (draft: TaskDraft) => void;
  initialListId: string;
  initialDate: string | null;
  timezone: string;
  lists: CountedList[];
  upcoming: boolean;
  onClose: () => void;
  onCreated: (task: Task) => void;
}) {
  const { t } = useLanguage();
  const goToLogin = useLoginRedirect();
  const { pending, run, message, fields } = useApiRequest();
  const formId = useId();
  const form = useRef<HTMLFormElement>(null);
  const [initial] = useState<TaskDraft>(() => ({
    title: "",
    description: "",
    list_id: initialListId,
    priority: "medium",
    status: "todo",
    due_date: initialDate ?? "",
    due_time: "",
    reminders: [],
  }));
  const [draft, setDraft] = useState(restoredDraft ?? initial);
  const [tried, setTried] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  useEffect(() => {
    if (message && !pending) {
      const invalid = form.current?.querySelector<HTMLElement>(
        '[aria-invalid="true"]',
      );
      (invalid?.querySelector<HTMLInputElement>("input") ?? invalid)?.focus();
    }
  }, [pending, message]);

  function dismiss() {
    if (pending) return;
    if (JSON.stringify(draft) === JSON.stringify(initial)) onClose();
    else setConfirmDiscard(true);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setTried(true);
    const titleError = taskTitleError(draft.title);
    if (titleError || !descriptionFits(draft.description)) {
      form.current
        ?.querySelector<HTMLElement>(titleError ? "input" : "textarea")
        ?.focus();
      return;
    }
    const invalid = form.current?.querySelector<HTMLInputElement>(
      'input[type="date"]:invalid, input[type="time"]:invalid',
    );
    if (invalid) {
      invalid.focus();
      invalid.reportValidity();
      return;
    }
    void run(
      async () => {
        const response = await sendApiRequest("tasks", "POST", {
          title: draft.title,
          description: draft.description || null,
          list_id: draft.list_id,
          priority: draft.priority,
          status: draft.status,
          due_date: draft.due_date || null,
          due_time: draft.due_time || null,
          due_timezone: draft.due_time ? timezone : null,
          reminder_offsets_minutes: draft.reminders,
        });
        onCreated(taskSchema.parse(await response.json()));
      },
      () => {
        onExpired(draft);
        goToLogin();
      },
    );
  }

  return (
    <>
      <Modal
        open
        appearance="editor"
        title={t("task.create")}
        onDismiss={dismiss}
        busy={pending}
      >
        <button
          type="button"
          className="button workspace-editor-back"
          disabled={pending}
          onClick={(event) => {
            event.currentTarget.focus();
            dismiss();
          }}
        >
          <Icon name="back" /> {t("common.back")}
        </button>
        <form
          ref={form}
          id={formId}
          className="editor-form workspace-editor-form"
          noValidate
          onSubmit={submit}
        >
          <TaskFields
            draft={draft}
            setDraft={setDraft}
            lists={lists}
            pending={pending}
            tried={tried}
            fields={fields}
            timezone={timezone}
            upcoming={upcoming}
            showTimezone
          />
          {message && (
            <p className="account-error" role="alert">
              {message}
            </p>
          )}
        </form>
        <div className="actions workspace-editor-actions">
          <button
            className="button"
            type="button"
            disabled={pending}
            onClick={(event) => {
              event.currentTarget.focus();
              dismiss();
            }}
          >
            {t("common.cancel")}
          </button>
          <button
            className="button button--primary"
            form={formId}
            type="submit"
            disabled={pending}
          >
            {t(pending ? "common.saving" : "task.create")}
          </button>
        </div>
      </Modal>
      <DiscardDialog
        draft
        open={confirmDiscard}
        onDismiss={() => setConfirmDiscard(false)}
        onDiscard={onClose}
      />
    </>
  );
}
