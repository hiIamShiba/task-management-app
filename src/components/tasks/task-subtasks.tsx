"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Field } from "@/components/shell/feedback";
import type { Task, TaskPage } from "@/contracts/resources";
import { useLanguage } from "@/messages/provider";
import { statusKeys, taskTitleError } from "./task-copy";

export function TaskSubtasks({
  page,
  busy,
  message,
  notice,
  invalidTitle,
  onCreate,
  onOpen,
  onToggle,
  onLoadMore,
  onReload,
}: {
  page: TaskPage;
  busy: boolean;
  message: string | null;
  notice?: string;
  invalidTitle: boolean;
  onCreate: (title: string, done: () => void) => void;
  onOpen: (id: string) => void;
  onToggle: (task: Task) => void;
  onLoadMore: () => void;
  onReload?: () => void;
}) {
  const { t } = useLanguage();
  const [title, setTitle] = useState("");
  const [tried, setTried] = useState(false);
  const error = tried ? taskTitleError(title) : undefined;
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setTried(true);
    if (taskTitleError(title)) {
      event.currentTarget.querySelector("input")?.focus();
      return;
    }
    onCreate(title, () => {
      setTitle("");
      setTried(false);
    });
  }

  return (
    <section className="workspace-subtasks" aria-label={t("task.subtasks")}>
      <h3>{t("task.subtasks")}</h3>
      <form className="workspace-subtask-form" noValidate onSubmit={submit}>
        <Field
          label={t("task.subtaskTitle")}
          error={
            error
              ? t(error, { max: 200 })
              : invalidTitle
                ? t("error.invalidField")
                : undefined
          }
        >
          {(props) => (
            <input
              {...props}
              required
              value={title}
              readOnly={busy}
              onChange={(event) => setTitle(event.target.value)}
            />
          )}
        </Field>
        <button className="button" disabled={busy} type="submit">
          {t("task.addSubtask")}
        </button>
      </form>
      {message && (
        <p className="account-error" role="alert">
          {message}
        </p>
      )}
      {onReload && (
        <button
          className="button"
          type="button"
          disabled={busy}
          onClick={onReload}
        >
          {t("common.reload")}
        </button>
      )}
      {page.items.length > 0 ? (
        <ul className="workspace-subtask-rows">
          {page.items.map((task) => (
            <li key={task.id}>
              <Link
                href={`/app/tasks/${task.id}`}
                prefetch={false}
                onNavigate={(event) => {
                  event.preventDefault();
                  if (!busy) onOpen(task.id);
                }}
              >
                {task.title}
              </Link>
              <span className="muted">{t(statusKeys[task.status])}</span>
              <button
                type="button"
                className="button"
                aria-disabled={busy || undefined}
                aria-label={t(
                  task.status === "completed"
                    ? "task.reopenNamed"
                    : "task.completeNamed",
                  { title: task.title },
                )}
                onClick={(event) => {
                  if (busy) return;
                  event.currentTarget.focus();
                  onToggle(task);
                }}
              >
                {t(
                  task.status === "completed" ? "task.reopen" : "task.complete",
                )}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">{t("task.noSubtasks")}</p>
      )}
      {page.next_cursor && (
        <button
          className="button"
          type="button"
          disabled={busy}
          onClick={onLoadMore}
        >
          {t("task.loadMoreSubtasks")}
        </button>
      )}
      <div role="status" className="muted">
        {busy ? t("common.loading") : notice}
      </div>
    </section>
  );
}
