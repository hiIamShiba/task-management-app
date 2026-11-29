"use client";

import { useId, useState } from "react";
import { Field } from "@/components/shell/feedback";
import type { FieldErrors } from "@/contracts/errors";
import {
  descriptionFits,
  maxDescriptionLength,
  prioritySchema,
  statusSchema,
  type CountedList,
  type Task,
} from "@/contracts/resources";
import { useLanguage } from "@/messages/provider";
import { ReminderFields } from "./reminder-fields";
import { statusKeys, taskTitleError } from "./task-copy";

export type TaskDraft = Pick<
  Task,
  "title" | "priority" | "status" | "list_id"
> & {
  description: string;
  due_date: string;
  due_time: string;
  reminders: Task["reminder_offsets_minutes"];
};

export function TaskFields({
  draft,
  setDraft,
  lists,
  pending,
  tried,
  fields,
  timezone,
  fixedList,
  upcoming,
  showTimezone = false,
}: {
  draft: TaskDraft;
  setDraft: (next: TaskDraft) => void;
  lists: CountedList[];
  pending: boolean;
  tried: boolean;
  fields: FieldErrors;
  timezone: string;
  fixedList?: boolean;
  upcoming?: boolean;
  showTimezone?: boolean;
}) {
  const { t } = useLanguage();
  const hintId = useId();
  const [remindersCleared, setRemindersCleared] = useState(false);
  const titleError = taskTitleError(draft.title);
  const longDescription = !descriptionFits(draft.description);
  return (
    <>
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
            ? t("task.descriptionTooLong", { max: maxDescriptionLength })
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
              disabled={pending || fixedList}
              onChange={(event) =>
                setDraft({ ...draft, list_id: event.target.value })
              }
            >
              {!lists.some((list) => list.id === draft.list_id) && (
                <option value={draft.list_id}>{t("task.currentList")}</option>
              )}
              {lists.map((list) => (
                <option key={list.id} value={list.id}>
                  {list.is_system ? t("nav.inbox") : list.name}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field
          label={t("task.priority")}
          error={fields.priority ? t("error.invalidField") : undefined}
        >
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
        <Field
          label={t("task.status")}
          error={fields.status ? t("error.invalidField") : undefined}
        >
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
              aria-describedby={
                [props["aria-describedby"], upcoming ? hintId : undefined]
                  .filter(Boolean)
                  .join(" ") || undefined
              }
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
          error={
            fields.due_time || fields.due_timezone
              ? t("error.invalidField")
              : undefined
          }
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
      {upcoming && (
        <p className="muted" id={hintId}>
          {t("task.upcomingDateHint")}
        </p>
      )}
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
      {(draft.due_date || showTimezone) && (
        <p className="muted">
          {t("task.deadlineZone", {
            timezone,
          })}
        </p>
      )}
    </>
  );
}
