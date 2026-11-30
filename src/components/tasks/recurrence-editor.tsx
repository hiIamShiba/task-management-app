"use client";

import {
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
import { Feedback } from "@/components/shell/feedback";
import { DiscardDialog, Modal } from "@/components/shell/modal";
import {
  recurrenceSeriesSchema,
  type RecurrenceSeries,
} from "@/contracts/recurrence";
import { descriptionFits } from "@/contracts/resources";
import { useLanguage } from "@/messages/provider";
import type { RecurrenceRule } from "@/recurrence/calendar";
import type { MissingDayPolicy } from "@/recurrence/monthly";
import {
  MissingDayDialog,
  RecurrenceScheduleFields,
  TemplateSubtaskFields,
  recurrenceInput,
  recurrenceTaskFields,
  templateSubtaskErrors,
  validateRecurrenceSchedule,
} from "./recurrence-fields";
import { taskTitleError } from "./task-copy";
import { TaskFields, type TaskDraft } from "./task-fields";
import { useLoginRedirect } from "./use-login-redirect";

export function RecurrenceEditor({
  seriesId,
  onDismiss,
  onSaved,
}: {
  seriesId: string;
  onDismiss: () => void;
  onSaved: () => void;
}) {
  const { t } = useLanguage();
  const goToLogin = useLoginRedirect();
  const request = useApiRequest();
  const [series, setSeries] = useState<RecurrenceSeries>();
  const [busy, setBusy] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const form = useRef<{ hasChanges: () => boolean }>(null);

  function dismiss() {
    if (busy) return;
    if (form.current?.hasChanges()) setConfirmDiscard(true);
    else onDismiss();
  }

  function reload() {
    void request.run(async () => {
      const response = await sendApiRequest(`recurrence-series/${seriesId}`);
      setSeries(recurrenceSeriesSchema.parse(await response.json()));
    }, goToLogin);
  }

  return (
    <Modal
      open
      appearance="editor"
      title={t("task.editSeries")}
      busy={busy || request.pending}
      onOpen={reload}
      onDismiss={dismiss}
    >
      {series ? (
        <RecurrenceForm
          key={series.version}
          formRef={form}
          onDismiss={dismiss}
          onSaved={onSaved}
          series={series}
          reload={reload}
          loading={request.pending}
          onBusy={setBusy}
        />
      ) : (
        <>
          {request.pending && <Feedback state={{ kind: "loading" }} />}
          <button className="button" type="button" onClick={onDismiss}>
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
          onDiscard={onDismiss}
        />
      )}
    </Modal>
  );
}

function RecurrenceForm({
  series,
  onDismiss,
  onSaved,
  reload,
  loading,
  onBusy,
  formRef,
}: {
  series: RecurrenceSeries;
  onDismiss: () => void;
  onSaved: () => void;
  reload: () => void;
  loading: boolean;
  onBusy: (busy: boolean) => void;
  formRef: Ref<{ hasChanges: () => boolean }>;
}) {
  const { t } = useLanguage();
  const goToLogin = useLoginRedirect();
  const request = useApiRequest();
  const [submitted, setSubmitted] = useState(false);
  const [draft, setDraft] = useState<TaskDraft>(() => ({
    list_id: series.list_id,
    due_date: series.start_date,
    title: series.template.title,
    description: series.template.description ?? "",
    priority: series.template.priority,
    status: "todo",
    due_time: series.template.due_time ?? "",
    reminders: series.template.reminder_offsets_minutes,
  }));
  const [rule, setRule] = useState(series.rule);
  const [policyDialog, setPolicyDialog] = useState<"preview" | "save">();
  const [subtasks, setSubtasks] = useState(() =>
    series.template_subtasks.map((item, index) => ({ key: index, item })),
  );
  function snapshot() {
    return JSON.stringify(recurrenceInput(draft, subtasks, rule));
  }
  const [initialSnapshot] = useState(snapshot);
  useImperativeHandle(formRef, () => ({
    hasChanges: () => snapshot() !== initialSnapshot,
  }));
  const busy = request.pending || loading;
  const schedule = validateRecurrenceSchedule(
    draft.due_date,
    rule,
    series.last_generated_date,
  );

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setSubmitted(true);
    if (
      !schedule.validDate ||
      !schedule.selectedDays.length ||
      taskTitleError(draft.title) ||
      !descriptionFits(draft.description) ||
      templateSubtaskErrors(subtasks).some(
        ({ title, description }) => title || description,
      )
    )
      return;
    const invalidTime = event.currentTarget.querySelector<HTMLInputElement>(
      'input[type="time"]:invalid',
    );
    if (invalidTime) {
      invalidTime.reportValidity();
      return;
    }
    if (schedule.policyRequired) {
      const { submitter } = event.nativeEvent as SubmitEvent;
      if (submitter instanceof HTMLElement) submitter.focus();
      setPolicyDialog("save");
    } else save(rule);
  }

  function confirmPolicy(policy: MissingDayPolicy) {
    if (rule.frequency !== "monthly") return;
    const confirmed = { ...rule, missing_day_policy: policy };
    setRule(confirmed);
    setPolicyDialog(undefined);
    if (policyDialog === "save") save(confirmed);
  }

  function save(rule: RecurrenceRule) {
    onBusy(true);
    void request
      .run(async () => {
        await sendApiRequest(
          `recurrence-series/${series.id}`,
          "PATCH",
          recurrenceInput(draft, subtasks, rule),
          series.version,
        );
        onSaved();
      }, goToLogin)
      .finally(() => onBusy(false));
  }

  return (
    <>
      <form
        className="editor-form workspace-editor-form"
        noValidate
        onSubmit={submit}
      >
        <TaskFields
          draft={draft}
          setDraft={setDraft}
          lists={[]}
          pending={busy}
          tried={submitted}
          fields={recurrenceTaskFields(request.fields)}
          timezone={series.timezone}
          repeat={{
            kind: "series",
            value: rule.frequency,
            timezone: series.timezone,
          }}
        />
        <RecurrenceScheduleFields
          startDate={draft.due_date}
          rule={rule}
          setRule={setRule}
          lastGeneratedDate={series.last_generated_date}
          onChoosePolicy={() => setPolicyDialog("preview")}
          busy={busy}
          submitted={submitted}
          fields={request.fields}
        />
        <TemplateSubtaskFields
          subtasks={subtasks}
          setSubtasks={setSubtasks}
          busy={busy}
          submitted={submitted}
          fields={request.fields}
        />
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
