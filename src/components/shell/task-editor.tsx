"use client";

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent,
} from "react";
import type { MessageKey } from "@/messages/catalog";
import { useLanguage } from "@/messages/provider";
import { Field } from "./feedback";
import { Icon } from "./icon";

export type TaskFields = { title: string; description: string };

const titleLimit = 200;

export function TaskEditor({
  fields,
  onChange,
  onClose,
  onSave,
}: {
  fields: TaskFields;
  onChange: (change: Partial<TaskFields>) => void;
  onClose: () => void;
  onSave: (fields: TaskFields) => void;
}) {
  const { t } = useLanguage();
  const [submitted, setSubmitted] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const title = useRef<HTMLInputElement>(null);
  function closeFromButton(event: MouseEvent<HTMLButtonElement>) {
    event.currentTarget.focus();
    onClose();
  }
  const trimmedTitle = fields.title.trim();
  let error: MessageKey | undefined;
  if (!trimmedTitle) error = "validation.titleRequired";
  else if (Array.from(trimmedTitle).length > titleLimit)
    error = "validation.titleTooLong";

  useEffect(() => {
    heading.current?.focus();
  }, []);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (error) {
      setSubmitted(true);
      title.current?.focus();
      return;
    }
    onSave({ ...fields, title: trimmedTitle });
  }

  return (
    <section
      id="task-editor"
      className="task-editor"
      aria-labelledby="task-editor-title"
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.defaultPrevented) {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <div className="editor-header">
        <button
          type="button"
          className="editor-back icon-button"
          aria-label={t("common.back")}
          onClick={closeFromButton}
        >
          <Icon name="back" />
        </button>
        <h2 tabIndex={-1} id="task-editor-title" ref={heading}>
          {t("task.details")}
        </h2>
        <button
          type="button"
          className="editor-close icon-button"
          aria-label={t("common.close")}
          onClick={closeFromButton}
        >
          <Icon name="close" />
        </button>
      </div>
      <form className="editor-form" onSubmit={submit} noValidate>
        {submitted && error && (
          <p className="field-error" role="alert">
            {t("error.validation")}
          </p>
        )}
        <Field
          label={t("task.title")}
          error={submitted && error ? t(error, { max: titleLimit }) : undefined}
        >
          {(props) => (
            <input
              {...props}
              ref={title}
              required
              value={fields.title}
              onChange={(event) => onChange({ title: event.target.value })}
            />
          )}
        </Field>
        <Field label={t("task.description")}>
          {(props) => (
            <textarea
              {...props}
              rows={5}
              maxLength={10000}
              value={fields.description}
              onChange={(event) =>
                onChange({ description: event.target.value })
              }
            />
          )}
        </Field>
        <div className="actions">
          <button type="button" className="button" onClick={onClose}>
            {t("common.cancel")}
          </button>
          <button type="submit" className="button button--primary">
            {t("common.save")}
          </button>
        </div>
      </form>
    </section>
  );
}
