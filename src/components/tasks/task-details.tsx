"use client";

import { useId, useState, type FormEvent } from "react";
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
  taskSchema,
  type CountedList,
  type Task,
  type TaskDetails,
  type TaskPatch,
} from "@/contracts/resources";
import type { MessageKey } from "@/messages/catalog";
import { useLanguage } from "@/messages/provider";
import { useLoginRedirect } from "./use-login-redirect";
import { DeletionDialog } from "./deletion-dialog";
import { statusKeys, taskTitleError } from "./task-copy";
import { TaskSubtasks } from "./task-subtasks";
import { TaskCompletionDialog } from "./task-completion-dialog";
import { useWorkspaceNotice } from "./workspace-notice";
import { RecurrenceEditor } from "./recurrence-editor";
import { ReminderFields } from "./reminder-fields";

function taskFields(task: Task) {
  return {
    title: task.title,
    description: task.description ?? "",
    list_id: task.list_id,
    priority: task.priority,
    status: task.status,
    due_date: task.due_date ?? "",
    due_time: task.due_time ?? "",
    reminders: task.reminder_offsets_minutes,
  };
}

function editableState(task: Task) {
  return JSON.stringify([
    taskFields(task),
    task.parent_task_id,
    task.due_timezone,
  ]);
}

export function TaskDetailsEditor({
  details,
  lists,
  timezone,
  onClose,
  onOpen,
}: {
  details: TaskDetails;
  lists: CountedList[];
  timezone: string;
  onClose: () => void;
  onOpen: (next: TaskDetails) => void;
}) {
  const { t } = useLanguage();
  const goToLogin = useLoginRedirect();
  const router = useRouter();
  const notice = useWorkspaceNotice();
  const formId = useId();
  const { run, pending: saving, message, fields, code } = useApiRequest();
  const hierarchy = useApiRequest();
  const pending = saving || hierarchy.pending;
  const [base, setBase] = useState(details);
  const [draft, setDraft] = useState(() => taskFields(details.task));
  const [tried, setTried] = useState(false);
  const [remindersCleared, setRemindersCleared] = useState(false);
  const [subtaskNotice, setSubtaskNotice] = useState<MessageKey>();
  const [dialog, setDialog] = useState<
    | { kind: "discard"; target?: string }
    | { kind: "delete" }
    | { kind: "editSeries" }
    | { kind: "deleteSeries" }
    | { kind: "complete"; task: Task }
  >();
  const path = `tasks/${details.task.id}`;
  const current = taskFields(base.task);
  const patch: TaskPatch = {
    ...(current.due_date !== draft.due_date
      ? { due_date: draft.due_date || null }
      : {}),
    ...(current.due_time !== draft.due_time
      ? { due_time: draft.due_time || null }
      : {}),
    ...(current.reminders.join() !== draft.reminders.join()
      ? { reminder_offsets_minutes: draft.reminders }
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

  async function readDetails(id: string, cursor?: string) {
    const query = cursor
      ? `?${new URLSearchParams({ subtask_cursor: cursor })}`
      : "";
    const response = await sendApiRequest(`tasks/${id}${query}`);
    return taskDetailsSchema.parse(await response.json());
  }

  function runHierarchy(action: () => Promise<void>) {
    void hierarchy.run(async () => {
      setSubtaskNotice(undefined);
      await action();
    }, goToLogin);
  }

  function leave(target?: string) {
    if (target) {
      runHierarchy(async () => onOpen(await readDetails(target)));
    } else {
      onClose();
    }
  }

  function dismiss(target?: string) {
    if (pending) return;
    if (dirty) setDialog({ kind: "discard", target });
    else leave(target);
  }

  async function refreshSubtasks() {
    const newer = await readDetails(base.task.id);
    setBase((previous) => ({
      ...newer,
      // Keep the old ETag for a dirty edit if another session changed its fields.
      task:
        editableState(previous.task) === editableState(newer.task)
          ? newer.task
          : previous.task,
    }));
  }

  function createSubtask(title: string, done: () => void) {
    runHierarchy(async () => {
      await sendApiRequest(`${path}/subtasks`, "POST", { title });
      done();
      setSubtaskNotice("task.subtaskCreated");
      router.refresh();
      await refreshSubtasks();
    });
  }

  function loadMoreSubtasks() {
    const cursor = base.subtasks.next_cursor;
    if (!cursor) return;
    runHierarchy(async () => {
      const { subtasks } = await readDetails(base.task.id, cursor);
      setBase((previous) => ({
        ...previous,
        subtasks: {
          items: [
            ...new Map(
              [...previous.subtasks.items, ...subtasks.items].map((task) => [
                task.id,
                task,
              ]),
            ).values(),
          ],
          next_cursor: subtasks.next_cursor,
        },
      }));
    });
  }

  async function changeSubtaskStatus(task: Task, status: "todo" | "completed") {
    const updated = taskSchema.parse(
      await (
        await sendApiRequest(
          `tasks/${task.id}`,
          "PATCH",
          { status },
          task.version,
        )
      ).json(),
    );
    setBase((previous) => ({
      ...previous,
      subtasks: {
        ...previous.subtasks,
        items: previous.subtasks.items.map((child) =>
          child.id === updated.id ? updated : child,
        ),
      },
    }));
    router.refresh();
    setSubtaskNotice(
      status === "completed" ? "task.completed" : "task.reopened",
    );
  }

  function toggleSubtask(task: Task) {
    runHierarchy(async () => {
      if (task.status === "completed") {
        await changeSubtaskStatus(task, "todo");
      } else {
        const child = await readDetails(task.id);
        if (child.task.version !== task.version) {
          await refreshSubtasks();
          setSubtaskNotice("task.subtaskChanged");
          return;
        }
        if (child.task_count > 1) setDialog({ kind: "complete", task });
        else await changeSubtaskStatus(task, "completed");
      }
    });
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
        title={t(base.recurrence ? "task.editOccurrence" : "task.details")}
        busy={pending}
        onDismiss={() => dismiss()}
      >
        <button
          type="button"
          className="button workspace-editor-back"
          onClick={(event) => {
            event.currentTarget.focus();
            dismiss();
          }}
          disabled={pending}
        >
          <Icon name="back" /> {t("common.back")}
        </button>
        {base.task.parent_task_id && (
          <button
            type="button"
            className="button"
            disabled={pending}
            onClick={() => dismiss(base.task.parent_task_id ?? undefined)}
          >
            {t("task.openParent")}
          </button>
        )}
        {base.recurrence && (
          <div className="series-actions">
            <span className="muted">{t("repeat.occurrenceBadge")}</span>
            {base.recurrence.active && (
              <button
                type="button"
                className="button"
                disabled={pending}
                onClick={() => setDialog({ kind: "editSeries" })}
              >
                {t("task.editSeries")}
              </button>
            )}
          </div>
        )}
        <form
          id={formId}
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
                  disabled={
                    pending ||
                    Boolean(base.task.parent_task_id) ||
                    Boolean(base.recurrence)
                  }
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
                  onChange={({ target }) => {
                    if (!target.value && draft.reminders.length)
                      setRemindersCleared(true);
                    setDraft({
                      ...draft,
                      due_date: target.value,
                      due_time: target.value ? draft.due_time : "",
                      reminders: target.value ? draft.reminders : [],
                    });
                  }}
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
                  onChange={({ target }) => {
                    if (!target.value && draft.reminders.length)
                      setRemindersCleared(true);
                    setDraft({
                      ...draft,
                      due_time: target.value,
                      reminders: target.value ? draft.reminders : [],
                    });
                  }}
                />
              )}
            </Field>
          </div>
          <ReminderFields
            available={Boolean(draft.due_date && draft.due_time)}
            offsets={draft.reminders}
            disabled={pending}
            cleared={remindersCleared}
            invalid={Boolean(fields.reminder_offsets_minutes)}
            onChange={(reminders) => {
              setRemindersCleared(false);
              setDraft({ ...draft, reminders });
            }}
          />
          {draft.due_date && (
            <p className="muted">
              {t("task.deadlineZone", {
                timezone:
                  (draft.due_time && base.task.due_timezone) ||
                  base.recurrence?.timezone ||
                  timezone,
              })}
            </p>
          )}
          {base.task_count > 1 && (
            <>
              {patch.status === "completed" && (
                <p role="status">{t("task.completeChildren")}</p>
              )}
              {base.task.status === "completed" && patch.status && (
                <p role="status">{t("task.reopenParentOnly")}</p>
              )}
              {patch.list_id && <p role="status">{t("task.moveChildren")}</p>}
            </>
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
                  const newer = await readDetails(base.task.id);
                  setBase(newer);
                  setDraft(taskFields(newer.task));
                  router.refresh();
                }, goToLogin)
              }
            >
              {t("common.reload")}
            </button>
          )}
        </form>
        <TaskSubtasks
          page={base.subtasks}
          busy={pending}
          message={hierarchy.message}
          notice={subtaskNotice ? t(subtaskNotice) : undefined}
          invalidTitle={Boolean(hierarchy.fields.title)}
          onCreate={createSubtask}
          onOpen={dismiss}
          onToggle={toggleSubtask}
          onLoadMore={loadMoreSubtasks}
          onReload={
            hierarchy.message ? () => runHierarchy(refreshSubtasks) : undefined
          }
        />
        <div className="actions workspace-editor-actions">
          <button
            type="button"
            className="button workspace-danger-link"
            disabled={pending}
            onClick={(event) => {
              event.currentTarget.focus();
              setDialog({ kind: "delete" });
            }}
          >
            {t(base.recurrence ? "task.deleteOccurrence" : "task.delete")}
          </button>
          {base.recurrence?.active && (
            <button
              type="button"
              className="button workspace-danger-link"
              disabled={pending}
              onClick={() => setDialog({ kind: "deleteSeries" })}
            >
              {t("repeat.deleteSeries")}
            </button>
          )}
          <button
            type="button"
            className="button"
            disabled={pending}
            onClick={(event) => {
              event.currentTarget.focus();
              dismiss();
            }}
          >
            {t("common.cancel")}
          </button>
          <button
            type="submit"
            form={formId}
            className="button button--primary"
            disabled={saveBlocked}
          >
            {t(saving ? "common.saving" : "common.save")}
          </button>
        </div>
      </Modal>
      <DiscardDialog
        open={dialog?.kind === "discard"}
        onDismiss={() => setDialog(undefined)}
        onDiscard={() => {
          setDialog(undefined);
          if (dialog?.kind === "discard") leave(dialog.target);
        }}
      />
      {dialog?.kind === "delete" && (
        <DeletionDialog
          kind={base.recurrence ? "occurrence" : "task"}
          id={details.task.id}
          onDismiss={() => setDialog(undefined)}
          onDeleted={() => {
            onClose();
            router.refresh();
            notice("task.deleted");
          }}
        />
      )}
      {dialog?.kind === "editSeries" && base.recurrence && (
        <RecurrenceEditor
          seriesId={base.recurrence.series_id}
          listId={base.task.list_id}
          lists={lists}
          timezone={base.recurrence.timezone}
          onDismiss={() => setDialog(undefined)}
          onSaved={() => {
            setDialog(undefined);
            router.refresh();
            notice("repeat.seriesSaved");
          }}
        />
      )}
      {dialog?.kind === "deleteSeries" && base.recurrence && (
        <DeletionDialog
          kind="series"
          id={base.recurrence.series_id}
          onDismiss={() => setDialog(undefined)}
          onDeleted={() => {
            onClose();
            router.refresh();
            notice("repeat.seriesDeleted");
          }}
        />
      )}
      {dialog?.kind === "complete" && (
        <TaskCompletionDialog
          onDismiss={() => setDialog(undefined)}
          onComplete={() => {
            const { task } = dialog;
            setDialog(undefined);
            runHierarchy(() => changeSubtaskStatus(task, "completed"));
          }}
        />
      )}
    </>
  );
}
