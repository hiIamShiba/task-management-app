"use client";

import {
  useId,
  useImperativeHandle,
  useRef,
  useState,
  type FormEvent,
  type Ref,
} from "react";
import {
  sendApiRequest,
  useApiRequest,
} from "@/components/account/account-request";
import { Feedback, Field } from "@/components/shell/feedback";
import { DiscardDialog, Modal } from "@/components/shell/modal";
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
  matchesStartDate,
  previewRecurrenceDates,
  type RecurrenceRule,
} from "@/recurrence/calendar";
import {
  missingDayPolicies,
  requiresMissingDayPolicy,
  type MissingDayPolicy,
  type MonthlyRule,
} from "@/recurrence/monthly";
import type { WeeklyRule } from "@/recurrence/weekly";
import { taskTitleError } from "./task-copy";
import { ReminderFields } from "./reminder-fields";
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
const monthDays = Array.from({ length: 31 }, (_, index) => index + 1);
const policyLabels = {
  skip_month: "repeat.skipMonth",
  use_last_day: "repeat.useLastDay",
} as const;

type EditorProps = {
  lists: CountedList[];
  listId: string;
  timezone: string;
  onDismiss: () => void;
  onSaved: () => void;
  seriesId?: string;
};

export function RecurrenceEditor(props: EditorProps) {
  const { t } = useLanguage();
  const goToLogin = useLoginRedirect();
  const request = useApiRequest();
  const [series, setSeries] = useState<RecurrenceSeries>();
  const [busy, setBusy] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const form = useRef<{ hasChanges: () => boolean }>(null);
  const creating = !props.seriesId;

  function dismiss() {
    if (busy) return;
    if (form.current?.hasChanges()) setConfirmDiscard(true);
    else props.onDismiss();
  }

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
      onDismiss={dismiss}
    >
      {(creating || series) && (
        <RecurrenceForm
          key={series?.version}
          {...props}
          formRef={form}
          onDismiss={dismiss}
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
      {confirmDiscard && (
        <DiscardDialog
          draft
          open
          onDismiss={() => setConfirmDiscard(false)}
          onDiscard={props.onDismiss}
        />
      )}
    </Modal>
  );
}

type TemplateItem = RecurrenceSeries["template_subtasks"][number];

function RecurrenceForm({
  lists,
  listId,
  timezone,
  series,
  onDismiss,
  onSaved,
  reload,
  loading,
  onBusy,
  formRef,
}: EditorProps & {
  series?: RecurrenceSeries;
  reload: () => void;
  loading: boolean;
  onBusy: (busy: boolean) => void;
  formRef: Ref<{ hasChanges: () => boolean }>;
}) {
  const { t, locale } = useLanguage();
  const goToLogin = useLoginRedirect();
  const request = useApiRequest();
  const daysErrorId = useId();
  const [submitted, setSubmitted] = useState(false);
  const [remindersCleared, setRemindersCleared] = useState(false);
  const [draft, setDraft] = useState({
    list_id: series?.list_id ?? listId,
    start_date: series?.start_date ?? "",
    title: series?.template.title ?? "",
    description: series?.template.description ?? "",
    priority: series?.template.priority ?? "medium",
    due_time: series?.template.due_time ?? "",
    reminders: series?.template.reminder_offsets_minutes ?? [],
    timezone: series?.timezone ?? timezone,
  });
  const [frequency, setFrequency] = useState(
    series?.rule.frequency ?? "weekly",
  );
  const [weekly, setWeekly] = useState<WeeklyRule>(
    series?.rule.frequency === "weekly"
      ? series.rule
      : {
          frequency: "weekly",
          interval_weeks: 1,
          weekdays: [],
        },
  );
  const [monthly, setMonthly] = useState<MonthlyRule>(
    series?.rule.frequency === "monthly"
      ? series.rule
      : {
          frequency: "monthly",
          month_days: [],
        },
  );
  const [policyDialog, setPolicyDialog] = useState<"preview" | "save">();
  const [subtasks, setSubtasks] = useState(() =>
    (series?.template_subtasks ?? []).map((item, index) => ({
      key: index,
      item,
    })),
  );
  function snapshot() {
    return JSON.stringify({
      draft,
      frequency,
      weekly,
      monthly,
      subtasks: subtasks.map(({ item }) => item),
    });
  }
  const [initialSnapshot] = useState(snapshot);
  useImperativeHandle(formRef, () => ({
    hasChanges: () => snapshot() !== initialSnapshot,
  }));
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
  const rule = frequency === "weekly" ? weekly : monthly;
  const selectedDays =
    rule.frequency === "weekly" ? rule.weekdays : rule.month_days;
  const showPolicy =
    rule.frequency === "monthly" && requiresMissingDayPolicy(rule.month_days);
  const policyRequired = showPolicy && !monthly.missing_day_policy;
  const mismatch =
    !series &&
    validDate &&
    selectedDays.length > 0 &&
    !policyRequired &&
    !matchesStartDate(draft.start_date, rule);
  const daysError =
    submitted && !selectedDays.length
      ? t("repeat.selectDay")
      : mismatch
        ? t("repeat.startMismatch")
        : undefined;
  const preview =
    validDate && selectedDays.length && !mismatch && !policyRequired
      ? previewRecurrenceDates(
          draft.start_date,
          rule,
          series?.last_generated_date,
        )
      : [];

  function selectDay(day: number, checked: boolean) {
    const days = checked
      ? [...selectedDays, day]
      : selectedDays.filter((value) => value !== day);
    if (frequency === "weekly") setWeekly({ ...weekly, weekdays: days });
    else setMonthly({ frequency: "monthly", month_days: days });
  }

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
      !selectedDays.length ||
      mismatch ||
      titleError ||
      descriptionTooLong ||
      subtaskErrors.some(({ title, description }) => title || description)
    )
      return;
    if (policyRequired) {
      const { submitter } = event.nativeEvent as SubmitEvent;
      if (submitter instanceof HTMLElement) submitter.focus();
      setPolicyDialog("save");
    } else save(rule);
  }

  function confirmPolicy(policy: MissingDayPolicy) {
    const confirmed = { ...monthly, missing_day_policy: policy };
    setMonthly(confirmed);
    setPolicyDialog(undefined);
    if (
      policyDialog === "save" &&
      (series || matchesStartDate(draft.start_date, confirmed))
    )
      save(confirmed);
  }

  function save(rule: RecurrenceRule) {
    const input = {
      template: {
        title: draft.title,
        description: draft.description || null,
        priority: draft.priority,
        due_time: draft.due_time || null,
        reminder_offsets_minutes: draft.reminders,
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
    <>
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
                onChange={({ target }) => {
                  if (!target.value && draft.reminders.length)
                    setRemindersCleared(true);
                  setDraft({
                    ...draft,
                    start_date: target.value,
                    due_time: target.value ? draft.due_time : "",
                    reminders: target.value ? draft.reminders : [],
                  });
                }}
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
          available={Boolean(validDate && draft.due_time)}
          offsets={draft.reminders}
          disabled={busy}
          cleared={remindersCleared}
          invalid={Boolean(
            request.fields["template.reminder_offsets_minutes"] ||
            request.fields.reminder_offsets_minutes,
          )}
          onChange={(reminders) => {
            setRemindersCleared(false);
            setDraft({ ...draft, reminders });
          }}
        />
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
        <Field label={t("repeat.frequency")}>
          {(props) => (
            <select
              {...props}
              disabled={busy || Boolean(series)}
              value={frequency}
              onChange={({ target }) =>
                setFrequency(target.value === "monthly" ? "monthly" : "weekly")
              }
            >
              <option value="weekly">{t("repeat.weekly")}</option>
              <option value="monthly">{t("repeat.monthly")}</option>
            </select>
          )}
        </Field>
        {frequency === "weekly" && (
          <Field label={t("repeat.label")}>
            {(props) => (
              <select
                {...props}
                disabled={busy}
                value={weekly.interval_weeks}
                onChange={({ target }) =>
                  setWeekly({ ...weekly, interval_weeks: Number(target.value) })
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
            <p className="field-error" id={daysErrorId}>
              {daysError}
            </p>
          )}
        </fieldset>
        {showPolicy && (
          <div className="repeat-policy">
            <p>
              {monthly.missing_day_policy
                ? t(policyLabels[monthly.missing_day_policy])
                : t("repeat.policyRequired")}
            </p>
            <button
              type="button"
              className="button"
              disabled={busy}
              onClick={(event) => {
                event.currentTarget.focus();
                setPolicyDialog("preview");
              }}
            >
              {t(
                monthly.missing_day_policy
                  ? "repeat.changePolicy"
                  : "repeat.choosePolicy",
              )}
            </button>
          </div>
        )}
        {preview.length > 0 && (
          <section className="repeat-preview">
            <h3>{t("repeat.preview")}</h3>
            <ol>
              {preview.map((date) => (
                <li key={date}>
                  <time dateTime={date}>
                    {formatCalendarDate(locale, date)}
                  </time>
                </li>
              ))}
            </ol>
          </section>
        )}
        <fieldset className="repeat-subtasks" disabled={busy}>
          <legend>{t("task.subtasks")}</legend>
          {subtasks.map(({ key, item }, index) => (
            <div className="repeat-subtask" key={key}>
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
                  submitted && subtaskErrors[index].description
                    ? true
                    : undefined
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
      {policyDialog && (
        <MissingDayDialog
          onCancel={() => setPolicyDialog(undefined)}
          onConfirm={confirmPolicy}
        />
      )}
    </>
  );
}

function MissingDayDialog({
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
