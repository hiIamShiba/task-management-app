"use client";

import { useId, useState, type FormEvent } from "react";
import {
  sendApiRequest,
  useApiRequest,
} from "@/components/account/account-request";
import { Feedback, Field } from "@/components/shell/feedback";
import { Modal } from "@/components/shell/modal";
import {
  recurrenceSeriesSchema,
  type RecurrenceSeries,
} from "@/contracts/recurrence";
import {
  dateSchema,
  prioritySchema,
  type CountedList,
} from "@/contracts/resources";
import { formatCalendarDate } from "@/messages/format";
import { useLanguage } from "@/messages/provider";
import {
  matchesStartWeekday,
  previewWeeklyDates,
  type WeeklyRule,
} from "@/recurrence/weekly";
import { taskTitleError } from "./task-copy";
import { useLoginRedirect } from "./use-login-redirect";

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

type EditorProps = {
  lists: CountedList[];
  listId: string;
  timezone: string;
  onDismiss: () => void;
  onSaved: () => void;
  seriesId?: string;
};

export function WeeklySeriesDialog(props: EditorProps) {
  const { t } = useLanguage();
  const goToLogin = useLoginRedirect();
  const request = useApiRequest();
  const [series, setSeries] = useState<RecurrenceSeries>();
  const [busy, setBusy] = useState(false);
  const creating = !props.seriesId;

  function reload() {
    if (!props.seriesId) return;
    void request.run(async () => {
      const response = await sendApiRequest(
        `recurrence-series/${props.seriesId}`,
      );
      setSeries(recurrenceSeriesSchema.parse(await response.json()));
    }, goToLogin);
  }

  return (
    <Modal
      open
      appearance="editor"
      title={t(creating ? "repeat.createSeries" : "task.editSeries")}
      busy={busy || request.pending}
      onOpen={reload}
      onDismiss={() => {
        if (!busy) props.onDismiss();
      }}
    >
      {(creating || series) && (
        <WeeklySeriesForm
          key={series?.version}
          {...props}
          series={series}
          reload={reload}
          loading={request.pending}
          onBusy={setBusy}
        />
      )}
      {!creating && !series && (
        <>
          {request.pending && <Feedback state={{ kind: "loading" }} />}
          <button className="button" type="button" onClick={props.onDismiss}>
            {t("common.cancel")}
          </button>
        </>
      )}
      {request.message && (
        <>
          <p role="alert" className="account-error">
            {request.message}
          </p>
          <button type="button" className="button" onClick={reload}>
            {t("common.retry")}
          </button>
        </>
      )}
    </Modal>
  );
}

type TemplateItem = RecurrenceSeries["template_subtasks"][number];

function WeeklySeriesForm({
  lists,
  listId,
  timezone,
  series,
  onDismiss,
  onSaved,
  reload,
  loading,
  onBusy,
}: EditorProps & {
  series?: RecurrenceSeries;
  reload: () => void;
  loading: boolean;
  onBusy: (busy: boolean) => void;
}) {
  const { t, locale } = useLanguage();
  const goToLogin = useLoginRedirect();
  const request = useApiRequest();
  const weekdayErrorId = useId();
  const [submitted, setSubmitted] = useState(false);
  const [draft, setDraft] = useState({
    list_id: series?.list_id ?? listId,
    start_date: series?.start_date ?? "",
    title: series?.template.title ?? "",
    description: series?.template.description ?? "",
    priority: series?.template.priority ?? "medium",
    due_time: series?.template.due_time ?? "",
    timezone: series?.timezone ?? timezone,
  });
  const [rule, setRule] = useState<WeeklyRule>(
    series?.rule ?? {
      frequency: "weekly",
      interval_weeks: 1,
      weekdays: [],
    },
  );
  const [subtasks, setSubtasks] = useState(() =>
    (series?.template_subtasks ?? []).map((item, index) => ({
      key: index,
      item,
    })),
  );
  const busy = request.pending || loading;
  const titleError = taskTitleError(draft.title);
  const descriptionTooLong = Array.from(draft.description).length > 10_000;
  const subtaskErrors = subtasks.map(({ item }) => ({
    title: taskTitleError(item.title),
    description: Array.from(item.description ?? "").length > 10_000,
  }));
  const validDate =
    dateSchema.safeParse(draft.start_date).success &&
    !draft.start_date.startsWith("0000");
  const mismatch =
    !series &&
    validDate &&
    rule.weekdays.length > 0 &&
    !matchesStartWeekday(draft.start_date, rule);
  const weekdayError =
    submitted && !rule.weekdays.length
      ? t("repeat.selectDay")
      : mismatch
        ? t("repeat.startMismatch")
        : undefined;
  const preview =
    validDate && rule.weekdays.length && !mismatch
      ? previewWeeklyDates(draft.start_date, rule, series?.last_generated_date)
      : [];

  function updateSubtask(index: number, change: Partial<TemplateItem>) {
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

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitted(true);
    if (
      busy ||
      !validDate ||
      !rule.weekdays.length ||
      mismatch ||
      titleError ||
      descriptionTooLong ||
      subtaskErrors.some(({ title, description }) => title || description)
    )
      return;
    const input = {
      template: {
        title: draft.title,
        description: draft.description || null,
        priority: draft.priority,
        due_time: draft.due_time || null,
      },
      template_subtasks: subtasks.map(({ item }) => item),
      rule,
    };
    const creating = !series;
    const payload = creating
      ? {
          ...input,
          list_id: draft.list_id,
          start_date: draft.start_date,
          timezone: draft.timezone.trim(),
        }
      : input;
    onBusy(true);
    void request
      .run(async () => {
        await sendApiRequest(
          series ? `recurrence-series/${series.id}` : "recurrence-series",
          series ? "PATCH" : "POST",
          payload,
          series?.version,
        );
        onSaved();
      }, goToLogin)
      .finally(() => onBusy(false));
  }

  return (
    <form className="editor-form workspace-editor-form" onSubmit={submit}>
      <Field
        label={t("task.title")}
        error={
          submitted && titleError
            ? t(titleError, { max: 200 })
            : request.fields["template.title"] && t("error.invalidField")
        }
      >
        {(props) => (
          <input
            {...props}
            required
            value={draft.title}
            disabled={busy}
            onChange={({ target }) =>
              setDraft({ ...draft, title: target.value })
            }
          />
        )}
      </Field>
      <Field
        label={t("task.description")}
        error={
          submitted && descriptionTooLong
            ? t("task.descriptionTooLong", { max: 10_000 })
            : undefined
        }
      >
        {(props) => (
          <textarea
            {...props}
            rows={3}
            value={draft.description}
            disabled={busy}
            onChange={({ target }) =>
              setDraft({ ...draft, description: target.value })
            }
          />
        )}
      </Field>
      <div className="workspace-task-options">
        {!series && (
          <Field label={t("task.list")}>
            {(props) => (
              <select
                {...props}
                value={draft.list_id}
                disabled={busy}
                onChange={({ target }) =>
                  setDraft({ ...draft, list_id: target.value })
                }
              >
                {lists.map((list) => (
                  <option key={list.id} value={list.id}>
                    {list.is_system ? t("nav.inbox") : list.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
        <Field label={t("task.priority")}>
          {(props) => (
            <select
              {...props}
              value={draft.priority}
              disabled={busy}
              onChange={({ target }) =>
                setDraft({
                  ...draft,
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
      </div>
      <div className="workspace-task-options">
        <Field
          label={t("repeat.startDate")}
          error={
            mismatch
              ? t("repeat.startMismatch")
              : request.fields.start_date || (submitted && !validDate)
                ? t("validation.date")
                : undefined
          }
        >
          {(props) => (
            <input
              {...props}
              type="date"
              min="0001-01-01"
              max="9999-12-31"
              required
              value={draft.start_date}
              readOnly={Boolean(series)}
              disabled={busy}
              onChange={({ target }) =>
                setDraft({
                  ...draft,
                  start_date: target.value,
                  due_time: target.value ? draft.due_time : "",
                })
              }
            />
          )}
        </Field>
        <Field label={t("task.dueTime")}>
          {(props) => (
            <input
              {...props}
              type="time"
              step={60}
              value={draft.due_time}
              disabled={busy || !validDate}
              onChange={({ target }) =>
                setDraft({ ...draft, due_time: target.value })
              }
            />
          )}
        </Field>
      </div>
      <Field
        label={t("repeat.timezone")}
        error={request.fields.timezone && t("error.invalidField")}
      >
        {(props) => (
          <input
            {...props}
            value={draft.timezone}
            maxLength={100}
            required
            readOnly={Boolean(series)}
            disabled={busy}
            spellCheck={false}
            onChange={({ target }) =>
              setDraft({ ...draft, timezone: target.value })
            }
          />
        )}
      </Field>
      <Field label={t("repeat.label")}>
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
      <fieldset
        className="weekly-days"
        disabled={busy}
        aria-describedby={weekdayError && weekdayErrorId}
      >
        <legend>{t("repeat.weekdays")}</legend>
        <div>
          {weekdays.map((day, index) => {
            const number = index + 1;
            return (
              <label key={day}>
                <input
                  type="checkbox"
                  checked={rule.weekdays.includes(number)}
                  onChange={({ target }) =>
                    setRule({
                      ...rule,
                      weekdays: target.checked
                        ? [...rule.weekdays, number]
                        : rule.weekdays.filter((day) => day !== number),
                    })
                  }
                />
                {t(`weekday.${day}`)}
              </label>
            );
          })}
        </div>
        {weekdayError && (
          <p className="field-error" id={weekdayErrorId}>
            {weekdayError}
          </p>
        )}
      </fieldset>
      {preview.length > 0 && (
        <section className="weekly-preview">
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
      <fieldset className="weekly-subtasks" disabled={busy}>
        <legend>{t("task.subtasks")}</legend>
        {subtasks.map(({ key, item }, index) => (
          <div className="weekly-subtask" key={key}>
            <Field
              label={t("task.subtaskTitle")}
              error={
                submitted && subtaskErrors[index].title
                  ? t(subtaskErrors[index].title, { max: 200 })
                  : undefined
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
                        parent_index: target.value
                          ? Number(target.value)
                          : null,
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
                submitted && subtaskErrors[index].description ? true : undefined
              }
            >
              <summary>{t("task.details")}</summary>
              <Field
                label={t("task.description")}
                error={
                  submitted && subtaskErrors[index].description
                    ? t("task.descriptionTooLong", { max: 10_000 })
                    : undefined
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
      {request.message && (
        <p role="alert" className="account-error">
          {request.message}
        </p>
      )}
      <div className="actions workspace-editor-actions">
        <button
          type="button"
          className="button"
          disabled={busy}
          onClick={onDismiss}
        >
          {t("common.cancel")}
        </button>
        {request.code === "VERSION_CONFLICT" ? (
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={reload}
          >
            {t("common.reload")}
          </button>
        ) : (
          <button
            type="submit"
            className="button button--primary"
            disabled={busy}
          >
            {t(request.pending ? "common.saving" : "common.save")}
          </button>
        )}
      </div>
    </form>
  );
}
