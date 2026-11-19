"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  sendApiRequest,
  useApiRequest,
} from "@/components/account/account-request";
import { Field } from "@/components/shell/feedback";
import { Icon } from "@/components/shell/icon";
import { DiscardDialog, Modal } from "@/components/shell/modal";
import {
  prioritySchema,
  statusSchema,
  taskDetailsSchema,
  type CountedList,
  type Task,
  type TaskDetails,
  type TaskPatch,
} from "@/contracts/resources";
import { useLanguage } from "@/messages/provider";
import { useLoginRedirect } from "./use-login-redirect";
import { DeletionDialog } from "./deletion-dialog";
import { statusKeys, taskTitleError } from "./task-copy";
import { useWorkspaceNotice } from "./workspace-notice";

function taskFields(task: Task) {
  return {
    title: task.title,
    description: task.description ?? "",
    list_id: task.list_id,
    priority: task.priority,
    status: task.status,
    due_date: task.due_date ?? "",
    due_time: task.due_time ?? "",
  };
}

export function TaskDetailsEditor({
  details,
  lists,
  timezone,
  onClose,
}: {
  details: TaskDetails;
  lists: CountedList[];
  timezone: string;
  onClose: () => void;
}) {
  const { t } = useLanguage();
  const goToLogin = useLoginRedirect();
  const router = useRouter();
  const notice = useWorkspaceNotice();
  const { run, pending, message, fields, code } = useApiRequest();
  const [base, setBase] = useState(details);
  const [draft, setDraft] = useState(() => taskFields(details.task));
  const [tried, setTried] = useState(false);
  const [dialog, setDialog] = useState<"discard" | "delete">();
  const path = `tasks/${details.task.id}`;
  const current = taskFields(base.task);
  const patch: TaskPatch = {
    ...(current.due_date !== draft.due_date
      ? { due_date: draft.due_date || null }
      : {}),
    ...(current.due_time !== draft.due_time
      ? { due_time: draft.due_time || null }
      : {}),
    ...(current.title !== draft.title ? { title: draft.title } : {}),
    ...(current.description !== draft.description
      ? { description: draft.description || null }
      : {}),
    ...(current.list_id !== draft.list_id ? { list_id: draft.list_id } : {}),
    ...(current.priority !== draft.priority
      ? { priority: draft.priority }
      : {}),
    ...(current.status !== draft.status ? { status: draft.status } : {}),
  };
  const dirty = Object.keys(patch).length > 0;
  const saveBlocked = pending || (dirty && code === "VERSION_CONFLICT");
  const titleError = taskTitleError(draft.title);
  const longDescription = Array.from(draft.description).length > 10_000;

  function dismiss() {
    if (pending) return;
    if (dirty) setDialog("discard");
    else onClose();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saveBlocked) return;
    const invalidDeadline = event.currentTarget.querySelector<HTMLInputElement>(
      'input[type="date"]:invalid, input[type="time"]:invalid',
    );
    if (invalidDeadline) {
      invalidDeadline.reportValidity();
      return;
    }
    if (!dirty) {
      onClose();
      return;
    }
    setTried(true);
    if (titleError || longDescription) {
      event.currentTarget
        .querySelector<HTMLElement>(titleError ? "input" : "textarea")
        ?.focus();
      return;
    }
    void run(async () => {
      await sendApiRequest(path, "PATCH", patch, base.task.version);
      onClose();
      router.refresh();
      notice("task.saved");
    }, goToLogin);
  }

  return (
    <>
      <Modal
        open
        appearance="editor"
        title={t("task.details")}
        busy={pending}
        onDismiss={dismiss}
      >
        <button
          type="button"
          className="button workspace-editor-back"
          onClick={dismiss}
          disabled={pending}
        >
          <Icon name="back" /> {t("common.back")}
        </button>
        <form
          className="editor-form workspace-editor-form"
          noValidate
          onSubmit={submit}
        >
          <Field
            label={t("task.title")}
            error={
              tried && titleError
                ? t(titleError, { max: 200 })
                : fields.title
                  ? t("error.invalidField")
                  : undefined
            }
          >
            {(props) => (
              <input
                {...props}
                required
                value={draft.title}
                readOnly={pending}
                onChange={(event) =>
                  setDraft({ ...draft, title: event.target.value })
                }
              />
            )}
          </Field>
          <Field
            label={t("task.description")}
            error={
              tried && longDescription
                ? t("task.descriptionTooLong", { max: 10_000 })
                : fields.description
                  ? t("error.invalidField")
                  : undefined
            }
          >
            {(props) => (
              <textarea
                {...props}
                rows={5}
                value={draft.description}
                readOnly={pending}
                onChange={(event) =>
                  setDraft({ ...draft, description: event.target.value })
                }
              />
            )}
          </Field>
          <div className="workspace-task-options">
            <Field
              label={t("task.list")}
              error={fields.list_id ? t("error.invalidField") : undefined}
            >
              {(props) => (
                <select
                  {...props}
                  value={draft.list_id}
                  disabled={pending || Boolean(base.task.parent_task_id)}
                  onChange={(event) =>
                    setDraft({ ...draft, list_id: event.target.value })
                  }
                >
                  {!lists.some((list) => list.id === draft.list_id) && (
                    <option value={draft.list_id}>
                      {t("task.currentList")}
                    </option>
                  )}
                  {lists.map((list) => (
                    <option key={list.id} value={list.id}>
                      {list.is_system ? t("nav.inbox") : list.name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label={t("task.priority")}>
              {(props) => (
                <select
                  {...props}
                  value={draft.priority}
                  disabled={pending}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      priority: prioritySchema.parse(event.target.value),
                    })
                  }
                >
                  {prioritySchema.options.map((priority) => (
                    <option key={priority} value={priority}>
                      {t(`priority.${priority}`)}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label={t("task.status")}>
              {(props) => (
                <select
                  {...props}
                  value={draft.status}
                  disabled={pending}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      status: statusSchema.parse(event.target.value),
                    })
                  }
                >
                  {statusSchema.options.map((status) => (
                    <option key={status} value={status}>
                      {t(statusKeys[status])}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </div>
          <div className="workspace-task-options">
            <Field
              label={t("task.dueDate")}
              error={fields.due_date ? t("validation.date") : undefined}
            >
              {(props) => (
                <input
                  {...props}
                  type="date"
                  min="0001-01-01"
                  max="9999-12-31"
                  value={draft.due_date}
                  disabled={pending}
                  onChange={({ target }) =>
                    setDraft({
                      ...draft,
                      due_date: target.value,
                      due_time: target.value ? draft.due_time : "",
                    })
                  }
                />
              )}
            </Field>
            <Field
              label={t("task.dueTime")}
              error={fields.due_time ? t("error.invalidField") : undefined}
            >
              {(props) => (
                <input
                  {...props}
                  type="time"
                  step={60}
                  value={draft.due_time}
                  disabled={pending || !draft.due_date}
                  onChange={({ target }) =>
                    setDraft({ ...draft, due_time: target.value })
                  }
                />
              )}
            </Field>
          </div>
          {draft.due_date && (
            <p className="muted">
              {t("task.deadlineZone", {
                timezone:
                  (draft.due_time && base.task.due_timezone) || timezone,
              })}
            </p>
          )}
          {base.task_count > 1 && patch.status === "completed" && (
            <p role="status">{t("task.completeChildren")}</p>
          )}
          {message && (
            <p role="alert" className="account-error">
              {message}
            </p>
          )}
          {code === "VERSION_CONFLICT" && (
            <button
              type="button"
              className="button"
              onClick={() =>
                void run(async () => {
                  const response = await sendApiRequest(path);
                  const newer = taskDetailsSchema.parse(await response.json());
                  setBase(newer);
                  setDraft(taskFields(newer.task));
                  router.refresh();
                }, goToLogin)
              }
            >
              {t("common.reload")}
            </button>
          )}
          <div className="actions workspace-editor-actions">
            <button
              type="button"
              className="button workspace-danger-link"
              disabled={pending}
              onClick={() => setDialog("delete")}
            >
              {t("task.delete")}
            </button>
            <button
              type="button"
              className="button"
              disabled={pending}
              onClick={dismiss}
            >
              {t("common.cancel")}
            </button>
            <button
              type="submit"
              className="button button--primary"
              disabled={saveBlocked}
            >
              {t(pending ? "common.saving" : "common.save")}
            </button>
          </div>
        </form>
      </Modal>
      <DiscardDialog
        open={dialog === "discard"}
        onDismiss={() => setDialog(undefined)}
        onDiscard={onClose}
      />
      {dialog === "delete" && (
        <DeletionDialog
          kind="task"
          id={details.task.id}
          onDismiss={() => setDialog(undefined)}
          onDeleted={() => {
            onClose();
            router.refresh();
            notice("task.deleted");
          }}
        />
      )}
    </>
  );
}
