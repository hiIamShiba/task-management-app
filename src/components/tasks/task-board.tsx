"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import {
  sendApiRequest,
  useApiRequest,
} from "@/components/account/account-request";
import { Feedback, Field } from "@/components/shell/feedback";
import { Icon } from "@/components/shell/icon";
import {
  taskDetailsSchema,
  taskPageSchema,
  type CountedList,
  type Task,
  type TaskDetails,
} from "@/contracts/resources";
import { useLanguage } from "@/messages/provider";
import { formatCalendarDate, formatDateTime } from "@/messages/format";
import { useDeadlineClock } from "./deadline-clock";
import { useLoginRedirect } from "./use-login-redirect";
import { ListActions } from "./list-controls";
import { listHref, statusKeys, taskTitleError } from "./task-copy";
import { TaskDetailsEditor } from "./task-details";
import { useWorkspaceNotice } from "./workspace-notice";

type TaskRow = Pick<
  Task,
  | "id"
  | "title"
  | "priority"
  | "status"
  | "version"
  | "due_date"
  | "due_timezone"
  | "due_at_utc"
  | "due_boundary_utc"
>;
type TaskRowsPage = { items: TaskRow[]; next_cursor: string | null };

export function TaskBoard({
  list,
  lists,
  initialPage,
  completed,
  initialDetails,
  timezone,
  asOf,
}: {
  list: CountedList;
  lists: CountedList[];
  initialPage: TaskRowsPage;
  completed: boolean;
  initialDetails?: TaskDetails;
  timezone: string;
  asOf: number;
}) {
  const { t, locale } = useLanguage();
  const goToLogin = useLoginRedirect();
  const router = useRouter();
  const notice = useWorkspaceNotice();
  const detailsRequest = useApiRequest();
  const pageRequest = useApiRequest();
  const [details, setDetails] = useState(initialDetails);
  const [failedTaskId, setFailedTaskId] = useState<string>();
  const [extra, setExtra] = useState<{
    base: TaskRowsPage;
    pages: TaskRowsPage;
  }>();
  const page = extra?.base === initialPage ? extra.pages : undefined;
  const nextCursor = page ? page.next_cursor : initialPage.next_cursor;
  const tasks = [
    ...new Map(
      [...initialPage.items, ...(page?.items ?? [])].map((task) => [
        task.id,
        task,
      ]),
    ).values(),
  ];
  const href = listHref(list);
  const now = useDeadlineClock(asOf, tasks);

  function openTask(id: string) {
    void detailsRequest.run(async () => {
      setFailedTaskId(id);
      const response = await sendApiRequest(`tasks/${id}`);
      setDetails(taskDetailsSchema.parse(await response.json()));
      setFailedTaskId(undefined);
    }, goToLogin);
  }

  function closeTask() {
    setDetails(undefined);
    if (initialDetails) router.replace(href);
  }

  function loadMore() {
    if (!nextCursor) return;
    void pageRequest.run(async () => {
      const query = new URLSearchParams({
        list_id: list.id,
        status: completed ? "completed" : "active",
        cursor: nextCursor,
      });
      const result = taskPageSchema.parse(
        await (await sendApiRequest(`tasks?${query}`)).json(),
      );
      setExtra({
        base: initialPage,
        pages: {
          items: [...(page?.items ?? []), ...result.items],
          next_cursor: result.next_cursor,
        },
      });
    }, goToLogin);
  }

  function reopen(task: TaskRow) {
    void detailsRequest.run(async () => {
      await sendApiRequest(
        `tasks/${task.id}`,
        "PATCH",
        { status: "todo" },
        task.version,
      );
      router.refresh();
      notice("task.reopened");
    }, goToLogin);
  }

  return (
    <div className="workspace-task-board">
      <div className="workspace-task-heading">
        <h1>{list.is_system ? t("nav.inbox") : list.name}</h1>
        <ListActions list={list} />
      </div>
      <QuickTask list={list} />
      <nav
        className="workspace-task-tabs"
        aria-label={t("task.filterByStatus")}
      >
        <Link
          href={href}
          prefetch={false}
          aria-current={completed ? undefined : "page"}
        >
          {t("task.active")}
        </Link>
        <Link
          href={`${href}?status=completed`}
          prefetch={false}
          aria-current={completed ? "page" : undefined}
        >
          {t("status.completed")}
        </Link>
      </nav>
      {detailsRequest.pending && <Feedback state={{ kind: "loading" }} />}
      {detailsRequest.message && (
        <div className="feedback feedback--error" role="alert">
          <p>{detailsRequest.message}</p>
          {failedTaskId && (
            <button
              type="button"
              className="button"
              onClick={() => openTask(failedTaskId)}
            >
              {t("common.retry")}
            </button>
          )}
          {detailsRequest.code === "VERSION_CONFLICT" && (
            <button
              type="button"
              className="button"
              onClick={() =>
                void detailsRequest.run(async () => {
                  router.refresh();
                })
              }
            >
              {t("common.reload")}
            </button>
          )}
        </div>
      )}
      {tasks.length ? (
        <ul className="workspace-task-rows">
          {tasks.map((task) => (
            <li key={task.id} className="workspace-task-row">
              <Link
                href={`/app/tasks/${task.id}`}
                prefetch={false}
                onNavigate={(event) => {
                  event.preventDefault();
                  if (!detailsRequest.pending) openTask(task.id);
                }}
              >
                <span className="row-mark">
                  <Icon
                    name={task.status === "completed" ? "completed" : "task"}
                  />
                </span>
                <span className="workspace-task-row-content">
                  <span className="row-title">{task.title}</span>
                  <span className="row-meta">
                    <span className="priority" data-priority={task.priority}>
                      {t(`priority.${task.priority}`)}
                    </span>
                    <span>{t(statusKeys[task.status])}</span>
                    {task.due_date && (
                      <time dateTime={task.due_at_utc ?? task.due_date}>
                        {task.due_at_utc && task.due_timezone
                          ? `${formatDateTime(locale, new Date(task.due_at_utc), task.due_timezone)} (${task.due_timezone})`
                          : formatCalendarDate(locale, task.due_date)}
                      </time>
                    )}
                    {task.status !== "completed" &&
                      task.due_boundary_utc &&
                      now >= Date.parse(task.due_boundary_utc) && (
                        <strong className="deadline-overdue">
                          {t("task.overdue")}
                        </strong>
                      )}
                  </span>
                </span>
              </Link>
              {task.status === "completed" && (
                <button
                  type="button"
                  className="button"
                  disabled={detailsRequest.pending}
                  onClick={() => reopen(task)}
                >
                  {t("task.reopen")}
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <div className="workspace-empty">
          <span className="row-mark">
            <Icon name={completed ? "completed" : "inbox"} />
          </span>
          <p role="status">
            {t(
              completed
                ? "empty.completed"
                : list.is_system
                  ? "empty.inbox"
                  : "empty.list",
            )}
          </p>
        </div>
      )}
      {pageRequest.message && (
        <p role="alert" className="account-error">
          {pageRequest.message}
        </p>
      )}
      {nextCursor && (
        <button
          type="button"
          className="button workspace-load-more"
          onClick={loadMore}
          disabled={pageRequest.pending}
        >
          {t(pageRequest.pending ? "common.loading" : "common.loadMore")}
        </button>
      )}
      {details && (
        <TaskDetailsEditor
          key={details.task.id}
          details={details}
          timezone={timezone}
          lists={lists}
          onClose={closeTask}
          onOpen={setDetails}
        />
      )}
    </div>
  );
}

function QuickTask({ list }: { list: CountedList }) {
  const { t } = useLanguage();
  const goToLogin = useLoginRedirect();
  const router = useRouter();
  const notice = useWorkspaceNotice();
  const { run, pending, message, fields } = useApiRequest();
  const [title, setTitle] = useState("");
  const [tried, setTried] = useState(false);
  const error = taskTitleError(title);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (error) {
      setTried(true);
      event.currentTarget.querySelector("input")?.focus();
      return;
    }
    void run(async () => {
      await sendApiRequest("tasks", "POST", {
        title,
        ...(list.is_system ? {} : { list_id: list.id }),
      });
      setTitle("");
      setTried(false);
      router.refresh();
      notice("task.created");
    }, goToLogin);
  }

  return (
    <form
      className="workspace-quick-task"
      onSubmit={submit}
      noValidate
      aria-busy={pending || undefined}
    >
      <div className="workspace-quick-fields">
        <Field
          label={t("task.title")}
          error={
            tried && error
              ? t(error, { max: 200 })
              : fields.title
                ? t("error.invalidField")
                : undefined
          }
        >
          {(props) => (
            <input
              {...props}
              value={title}
              required
              readOnly={pending}
              onChange={(event) => setTitle(event.target.value)}
            />
          )}
        </Field>
        <button
          type="submit"
          className="button button--primary"
          disabled={pending}
        >
          {t(pending ? "common.saving" : "task.add")}
        </button>
      </div>
      {message && (
        <p className="account-error" role="alert">
          {message}
        </p>
      )}
    </form>
  );
}
