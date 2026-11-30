"use client";

import { useId, useState } from "react";
import { Field } from "@/components/shell/feedback";
import { Modal } from "@/components/shell/modal";
import type { FieldErrors } from "@/contracts/errors";
import type { RecurrenceSeries } from "@/contracts/recurrence";
import {
  dateSchema,
  descriptionFits,
  maxDescriptionLength,
  prioritySchema,
} from "@/contracts/resources";
import { formatCalendarDate } from "@/messages/format";
import { useLanguage } from "@/messages/provider";
import {
  matchesStartDate,
  previewRecurrenceDates,
  type RecurrenceRule,
} from "@/recurrence/calendar";
import {
  missingDayPolicies,
  requiresMissingDayPolicy,
  type MissingDayPolicy,
} from "@/recurrence/monthly";
import { taskTitleError } from "./task-copy";
import type { TaskDraft } from "./task-fields";

const weekdays = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const;
const intervals = [
  "repeat.every1week",
  "repeat.every2weeks",
  "repeat.every3weeks",
] as const;
const monthDays = Array.from({ length: 31 }, (_, index) => index + 1);
const policyLabels = {
  skip_month: "repeat.skipMonth",
  use_last_day: "repeat.useLastDay",
} as const;

export type TemplateSubtask = RecurrenceSeries["template_subtasks"][number];
export type TemplateSubtaskRow = { key: number; item: TemplateSubtask };

export function recurrenceTaskFields(fields: FieldErrors): FieldErrors {
  return {
    ...Object.fromEntries(
      Object.entries(fields).map(([key, value]) => [
        key.replace(/^template\./, ""),
        value,
      ]),
    ),
    ...("start_date" in fields ? { due_date: fields.start_date } : {}),
  };
}

export function recurrenceInput(
  draft: TaskDraft,
  subtasks: TemplateSubtaskRow[],
  rule: RecurrenceRule,
) {
  const dueTime = draft.due_date && draft.due_time ? draft.due_time : null;
  return {
    template: {
      title: draft.title,
      description: draft.description || null,
      priority: draft.priority,
      due_time: dueTime,
      reminder_offsets_minutes: dueTime ? draft.reminders : [],
    },
    template_subtasks: subtasks.map(({ item }) => item),
    rule,
  };
}

export function templateSubtaskErrors(subtasks: TemplateSubtaskRow[]) {
  return subtasks.map(({ item }) => ({
    title: taskTitleError(item.title),
    description: !descriptionFits(item.description ?? ""),
  }));
}

export function validateRecurrenceSchedule(
  startDate: string,
  rule: RecurrenceRule,
  lastGeneratedDate?: string,
) {
  const validDate =
    dateSchema.safeParse(startDate).success && !startDate.startsWith("0000");
  const selectedDays =
    rule.frequency === "weekly" ? rule.weekdays : rule.month_days;
  const showPolicy =
    rule.frequency === "monthly" && requiresMissingDayPolicy(rule.month_days);
  const policyRequired = showPolicy && !rule.missing_day_policy;
  const mismatch =
    !lastGeneratedDate &&
    validDate &&
    selectedDays.length > 0 &&
    !policyRequired &&
    !matchesStartDate(startDate, rule);
  return { validDate, selectedDays, showPolicy, policyRequired, mismatch };
}

export function RecurrenceScheduleFields({
  startDate,
  rule,
  setRule,
  lastGeneratedDate,
  onChoosePolicy,
  busy,
  submitted,
  fields,
}: {
  startDate: string;
  rule: RecurrenceRule;
  setRule: (rule: RecurrenceRule) => void;
  lastGeneratedDate?: string;
  onChoosePolicy: () => void;
  busy: boolean;
  submitted: boolean;
  fields: FieldErrors;
}) {
  const { t, locale } = useLanguage();
  const daysErrorId = useId();
  const frequency = rule.frequency;
  const { validDate, selectedDays, showPolicy, policyRequired, mismatch } =
    validateRecurrenceSchedule(startDate, rule, lastGeneratedDate);
  const policy =
    rule.frequency === "monthly" ? rule.missing_day_policy : undefined;
  const daysError =
    submitted && !selectedDays.length
      ? t("repeat.selectDay")
      : fields["rule.weekdays"] || fields["rule.month_days"]
        ? t("error.invalidField")
        : undefined;
  const preview =
    validDate && selectedDays.length > 0 && !mismatch && !policyRequired
      ? previewRecurrenceDates(startDate, rule, lastGeneratedDate)
      : [];

  function selectDay(day: number, checked: boolean) {
    const days = checked
      ? [...selectedDays, day]
      : selectedDays.filter((value) => value !== day);
    if (rule.frequency === "weekly") setRule({ ...rule, weekdays: days });
    else setRule({ frequency: "monthly", month_days: days });
  }

  return (
    <>
      {rule.frequency === "weekly" && (
        <Field
          label={t("repeat.interval")}
          error={fields["rule.interval_weeks"] && t("error.invalidField")}
        >
          {(props) => (
            <select
              {...props}
              disabled={busy}
              value={rule.interval_weeks}
              onChange={({ target }) =>
                setRule({ ...rule, interval_weeks: Number(target.value) })
              }
            >
              {intervals.map((key, index) => (
                <option key={key} value={index + 1}>
                  {t(key)}
                </option>
              ))}
            </select>
          )}
        </Field>
      )}
      <fieldset
        className={
          frequency === "weekly"
            ? "repeat-days"
            : "repeat-days repeat-days--month"
        }
        disabled={busy}
        aria-invalid={Boolean(daysError) || undefined}
        aria-describedby={daysError && daysErrorId}
      >
        <legend>
          {t(frequency === "weekly" ? "repeat.weekdays" : "repeat.monthDays")}
        </legend>
        <div>
          {(frequency === "weekly" ? weekdays : monthDays).map(
            (label, index) => (
              <label key={label}>
                <input
                  type="checkbox"
                  checked={selectedDays.includes(index + 1)}
                  onChange={({ target }) =>
                    selectDay(index + 1, target.checked)
                  }
                />
                {typeof label === "string" ? t(`weekday.${label}`) : label}
              </label>
            ),
          )}
        </div>
        {daysError && (
          <p className="field-error" id={daysErrorId} role="alert">
            {daysError}
          </p>
        )}
      </fieldset>
      {showPolicy && (
        <div className="repeat-policy">
          <p>{policy ? t(policyLabels[policy]) : t("repeat.policyRequired")}</p>
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={(event) => {
              event.currentTarget.focus();
              onChoosePolicy();
            }}
          >
            {t(policy ? "repeat.changePolicy" : "repeat.choosePolicy")}
          </button>
        </div>
      )}
      {preview.length > 0 && (
        <section className="repeat-preview">
          <h3>{t("repeat.preview")}</h3>
          <ol>
            {preview.map((date) => (
              <li key={date}>
                <time dateTime={date}>{formatCalendarDate(locale, date)}</time>
              </li>
            ))}
          </ol>
        </section>
      )}
    </>
  );
}

export function TemplateSubtaskFields({
  subtasks,
  setSubtasks,
  busy,
  submitted,
  fields,
}: {
  subtasks: TemplateSubtaskRow[];
  setSubtasks: (subtasks: TemplateSubtaskRow[]) => void;
  busy: boolean;
  submitted: boolean;
  fields: FieldErrors;
}) {
  const { t } = useLanguage();
  const subtaskErrors = templateSubtaskErrors(subtasks);

  function updateSubtask(index: number, change: Partial<TemplateSubtask>) {
    setSubtasks(
      subtasks.map((row, at) =>
        index === at ? { ...row, item: { ...row.item, ...change } } : row,
      ),
    );
  }

  function removeSubtask(index: number) {
    const retained = new Map<number, number>();
    setSubtasks(
      subtasks.flatMap(({ key, item }, at) => {
        const parent = item.parent_index;
        if (at === index || (parent != null && !retained.has(parent)))
          return [];
        retained.set(at, retained.size);
        return [
          {
            key,
            item: {
              ...item,
              parent_index: parent == null ? null : retained.get(parent),
            },
          },
        ];
      }),
    );
  }

  return (
    <fieldset className="repeat-subtasks" disabled={busy}>
      <legend>{t("task.subtasks")}</legend>
      {subtasks.map(({ key, item }, index) => (
        <div className="repeat-subtask" key={key}>
          <Field
            label={t("task.subtaskTitle")}
            error={
              submitted && subtaskErrors[index].title
                ? t(subtaskErrors[index].title, { max: 200 })
                : fields[`template_subtasks.${index}.title`] &&
                  t("error.invalidField")
            }
          >
            {(props) => (
              <input
                {...props}
                required
                value={item.title}
                onChange={({ target }) =>
                  updateSubtask(index, { title: target.value })
                }
              />
            )}
          </Field>
          {index > 0 && (
            <Field label={t("repeat.templateParent")}>
              {(props) => (
                <select
                  {...props}
                  value={item.parent_index ?? ""}
                  onChange={({ target }) =>
                    updateSubtask(index, {
                      parent_index: target.value ? Number(target.value) : null,
                    })
                  }
                >
                  <option value="">{t("repeat.seriesRoot")}</option>
                  {subtasks.slice(0, index).map((parent, at) => (
                    <option value={at} key={parent.key}>
                      {parent.item.title || t("task.subtaskTitle")}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          )}
          <details
            open={
              (submitted && subtaskErrors[index].description) ||
              Boolean(fields[`template_subtasks.${index}.description`]) ||
              undefined
            }
          >
            <summary>{t("task.details")}</summary>
            <Field
              label={t("task.description")}
              error={
                submitted && subtaskErrors[index].description
                  ? t("task.descriptionTooLong", { max: maxDescriptionLength })
                  : fields[`template_subtasks.${index}.description`] &&
                    t("error.invalidField")
              }
            >
              {(props) => (
                <textarea
                  {...props}
                  rows={2}
                  value={item.description ?? ""}
                  onChange={({ target }) =>
                    updateSubtask(index, {
                      description: target.value || null,
                    })
                  }
                />
              )}
            </Field>
            <Field label={t("task.priority")}>
              {(props) => (
                <select
                  {...props}
                  value={item.priority ?? "medium"}
                  onChange={({ target }) =>
                    updateSubtask(index, {
                      priority: prioritySchema.parse(target.value),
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
          </details>
          <button
            type="button"
            className="button"
            onClick={() => removeSubtask(index)}
          >
            {t("repeat.removeSubtask")}
          </button>
        </div>
      ))}
      <button
        type="button"
        className="button"
        disabled={subtasks.length >= 100}
        onClick={() =>
          setSubtasks([
            ...subtasks,
            { key: (subtasks.at(-1)?.key ?? -1) + 1, item: { title: "" } },
          ])
        }
      >
        {t("task.addSubtask")}
      </button>
    </fieldset>
  );
}

export function MissingDayDialog({
  onCancel,
  onConfirm,
}: {
  onCancel: () => void;
  onConfirm: (policy: MissingDayPolicy) => void;
}) {
  const { t } = useLanguage();
  const radioGroup = useId();
  const [policy, setPolicy] = useState<MissingDayPolicy>();
  return (
    <Modal open title={t("repeat.policyTitle")} onDismiss={onCancel}>
      <p>{t("repeat.policyRequired")}</p>
      <div
        className="repeat-policy-options"
        role="group"
        aria-label={t("repeat.choosePolicy")}
      >
        {missingDayPolicies.map((choice, index) => (
          <label key={choice}>
            <input
              type="radio"
              name={radioGroup}
              value={choice}
              checked={policy === choice}
              data-initial-focus={index === 0 ? "" : undefined}
              onChange={() => setPolicy(choice)}
            />
            {t(policyLabels[choice])}
          </label>
        ))}
      </div>
      <p className="muted">{t("repeat.policyExample")}</p>
      <div className="actions">
        <button type="button" className="button" onClick={onCancel}>
          {t("common.cancel")}
        </button>
        <button
          type="button"
          className="button button--primary"
          disabled={!policy}
          onClick={() => {
            if (policy) onConfirm(policy);
          }}
        >
          {t("common.confirm")}
        </button>
      </div>
    </Modal>
  );
}
