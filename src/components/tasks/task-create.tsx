"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type RefObject,
} from "react";
import {
  sendApiRequest,
  useApiRequest,
} from "@/components/account/account-request";
import { Icon } from "@/components/shell/icon";
import { DiscardDialog, Modal } from "@/components/shell/modal";
import { recurrenceCreatedSchema } from "@/contracts/recurrence";
import {
  descriptionFits,
  taskSchema,
  timezoneSchema,
  type CountedList,
  type Task,
} from "@/contracts/resources";
import { useLanguage } from "@/messages/provider";
import { matchesStartDate, type RecurrenceRule } from "@/recurrence/calendar";
import type { MissingDayPolicy } from "@/recurrence/monthly";
import type { FullTaskDraft, RepeatDraft } from "./creation-draft";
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

export function TaskCreate({
  restoredDraft,
  onExpired,
  initialListId,
  initialDate,
  timezone,
  lists,
  upcoming,
  launcher,
  onClose,
  onCreated,
}: {
  restoredDraft?: FullTaskDraft;
  onExpired: (draft: FullTaskDraft) => void;
  initialListId: string;
  initialDate: string | null;
  timezone: string;
  lists: CountedList[];
  upcoming: boolean;
  launcher: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
  onCreated: (task: Task) => void;
}) {
  const { t } = useLanguage();
  const goToLogin = useLoginRedirect();
  const request = useApiRequest();
  const { pending, run } = request;
  const formId = useId();
  const form = useRef<HTMLFormElement>(null);
  const [initial] = useState<TaskDraft & { repeat: RepeatDraft }>(() => ({
    title: "",
    description: "",
    list_id: initialListId,
    priority: "medium",
    status: "todo",
    due_date: initialDate ?? "",
    due_time: "",
    reminders: [],
    repeat: {
      selection: "none",
      timezone,
      weekly: { frequency: "weekly", interval_weeks: 1, weekdays: [] },
      monthly: { frequency: "monthly", month_days: [] },
      subtasks: [],
    },
  }));
  const [draft, setDraft] = useState(() => ({
    ...initial,
    ...restoredDraft,
    repeat: restoredDraft?.repeat ?? initial.repeat,
  }));
  const [tried, setTried] = useState(false);
  const [validationAttempt, setValidationAttempt] = useState(0);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [policyDialog, setPolicyDialog] = useState<"preview" | "save">();
  const [requestedSelection, setRequestedSelection] =
    useState<RepeatDraft["selection"]>();
  const repeat = draft.repeat;
  const rule =
    repeat.selection === "none" ? undefined : repeat[repeat.selection];
  const schedule = rule && validateRecurrenceSchedule(draft.due_date, rule);
  const timezoneValid =
    !rule || timezoneSchema.safeParse(repeat.timezone.trim()).success;
  const fields = requestedSelection === repeat.selection ? request.fields : {};
  const message =
    requestedSelection === repeat.selection ? request.message : null;

  useEffect(() => {
    if ((validationAttempt || message) && !pending) {
      const invalid = form.current?.querySelector<HTMLElement>(
        '[aria-invalid="true"]',
      );
      (invalid?.querySelector<HTMLInputElement>("input") ?? invalid)?.focus();
    }
  }, [pending, message, validationAttempt]);

  function setRepeat(next: RepeatDraft) {
    setDraft({ ...draft, repeat: next });
  }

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
    if (
      !timezoneValid ||
      (schedule &&
        (!schedule.validDate ||
          !schedule.selectedDays.length ||
          schedule.mismatch)) ||
      (rule &&
        templateSubtaskErrors(repeat.subtasks).some(
          ({ title, description }) => title || description,
        ))
    ) {
      setValidationAttempt((attempt) => attempt + 1);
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
    if (schedule?.policyRequired) {
      const { submitter } = event.nativeEvent as SubmitEvent;
      if (submitter instanceof HTMLElement) submitter.focus();
      setPolicyDialog("save");
    } else save(rule);
  }

  function confirmPolicy(policy: MissingDayPolicy) {
    const confirmed = { ...repeat.monthly, missing_day_policy: policy };
    setRepeat({ ...repeat, monthly: confirmed });
    setPolicyDialog(undefined);
    if (
      policyDialog === "save" &&
      matchesStartDate(draft.due_date, confirmed)
    ) {
      save(confirmed);
    }
  }

  function save(rule?: RecurrenceRule) {
    setRequestedSelection(repeat.selection);
    void run(
      async () => {
        if (rule) {
          const response = await sendApiRequest("recurrence-series", "POST", {
            ...recurrenceInput(draft, repeat.subtasks, rule),
            list_id: draft.list_id,
            start_date: draft.due_date,
            timezone: repeat.timezone.trim(),
          });
          const { first_instance } = recurrenceCreatedSchema.parse(
            await response.json(),
          );
          onCreated(first_instance);
          return;
        }
        const dueTime =
          draft.due_date && draft.due_time ? draft.due_time : null;
        const response = await sendApiRequest("tasks", "POST", {
          title: draft.title,
          description: draft.description || null,
          list_id: draft.list_id,
          priority: draft.priority,
          status: draft.status,
          due_date: draft.due_date || null,
          due_time: dueTime,
          due_timezone: dueTime ? timezone : null,
          reminder_offsets_minutes: dueTime ? draft.reminders : [],
        });
        onCreated(taskSchema.parse(await response.json()));
      },
      () => {
        onExpired(
          rule?.frequency === "monthly"
            ? { ...draft, repeat: { ...repeat, monthly: rule } }
            : draft,
        );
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
        onOpen={() => form.current?.querySelector("input")?.focus()}
        returnFocusRef={launcher}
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
            setDraft={(taskFields) => setDraft({ ...taskFields, repeat })}
            lists={lists}
            pending={pending}
            tried={tried}
            fields={rule ? recurrenceTaskFields(fields) : fields}
            timezone={timezone}
            upcoming={upcoming}
            showTimezone
            repeat={{
              kind: "create",
              value: repeat.selection,
              onChange: (selection) => setRepeat({ ...repeat, selection }),
              startDateError: schedule?.mismatch
                ? t("repeat.startMismatch")
                : tried && schedule && !schedule.validDate
                  ? t("validation.date")
                  : undefined,
              timezone: repeat.timezone,
              timezoneError: tried && !timezoneValid,
              onTimezoneChange: (timezone) =>
                setRepeat({ ...repeat, timezone }),
            }}
          />
          {rule && (
            <>
              <RecurrenceScheduleFields
                startDate={draft.due_date}
                rule={rule}
                setRule={(rule) =>
                  setRepeat({ ...repeat, [rule.frequency]: rule })
                }
                onChoosePolicy={() => setPolicyDialog("preview")}
                busy={pending}
                submitted={tried}
                fields={fields}
              />
              <TemplateSubtaskFields
                subtasks={repeat.subtasks}
                setSubtasks={(subtasks) => setRepeat({ ...repeat, subtasks })}
                busy={pending}
                submitted={tried}
                fields={fields}
              />
            </>
          )}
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
      {policyDialog && (
        <MissingDayDialog
          onCancel={() => setPolicyDialog(undefined)}
          onConfirm={confirmPolicy}
        />
      )}
      <DiscardDialog
        draft
        open={confirmDiscard}
        onDismiss={() => setConfirmDiscard(false)}
        onDiscard={onClose}
      />
    </>
  );
}
