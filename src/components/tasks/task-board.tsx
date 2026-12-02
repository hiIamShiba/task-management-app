"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
  useTransition,
  type FormEvent,
} from "react";
import {
  ApiRequestError,
  sendApiRequest,
  useApiRequest,
} from "@/components/account/account-request";
import { Feedback, Field } from "@/components/shell/feedback";
import { Icon } from "@/components/shell/icon";
import { useHydrated } from "@/components/shell/use-hydrated";
import {
  taskSchema,
  taskDetailsSchema,
  planningViewSchema,
  taskCollectionPageSchema,
  type CountedList,
  type Task,
  type TaskCollectionQuery,
  type TaskDetails,
  type TaskFilters,
} from "@/contracts/resources";
import { useLanguage } from "@/messages/provider";
import { formatCalendarDate, formatDateTime } from "@/messages/format";
import { useDeadlineClock } from "./deadline-clock";
import { useLoginRedirect } from "./use-login-redirect";
import { ListActions } from "./list-controls";
import { statusKeys, taskQueryParams, taskTitleError } from "./task-copy";
import { TaskDetailsEditor } from "./task-details";
import { TaskCreate } from "./task-create";
import { TaskFilterForm } from "./task-filters";
import { TaskCompletionDialog } from "./task-completion-dialog";
import { useWorkspaceNotice } from "./workspace-notice";

import {
  useCreationDraft,
  clearCreationDraft,
  saveCreationDraft,
} from "./creation-draft";

type TaskRow = Pick<
  Task,
  | "id"
  | "list_id"
  | "title"
  | "priority"
  | "status"
  | "version"
  | "due_date"
  | "due_timezone"
  | "due_at_utc"
  | "due_boundary_utc"
> & { parent_title?: string };
type TaskRowsPage = { items: TaskRow[]; next_cursor: string | null };

export function TaskBoard({
  ownerId,
  href,
  list,
  lists,
  initialPage,
  filters,
  query,
  failure,
  initialDetails,
  timezone,
  asOf,
  todayDate,
  nextLocalDate,
}: {
  ownerId: string;
  href: string;
  list?: CountedList;
  lists: CountedList[];
  initialPage: (TaskRowsPage & { total_count: number }) | null;
  filters: TaskFilters;
  query: TaskCollectionQuery;
  failure?: "validation" | "load";
  initialDetails?: TaskDetails;
  timezone: string;
  asOf: number;
  todayDate?: string;
  nextLocalDate?: number;
}) {
  const { t, locale } = useLanguage();
  const goToLogin = useLoginRedirect();
  const router = useRouter();
  const notice = useWorkspaceNotice();
  const detailsRequest = useApiRequest();
  const pageRequest = useApiRequest();
  const [navigating, startNavigation] = useTransition();
  const [details, setDetails] = useState(initialDetails);
  const [creating, setCreating] = useState(false);
  const createLauncher = useRef<HTMLButtonElement>(null);
  const recovered = useCreationDraft(ownerId);
  const restoredDraft =
    recovered?.mode === "full" ? recovered.draft : undefined;
  const [editedQuickTitle, setQuickTitle] = useState<string>();
  const quickTitle =
    editedQuickTitle ?? (recovered?.mode === "quick" ? recovered.title : "");
  const [created, setCreated] = useState<{
    task: Task;
    mode: "full" | "quick";
  }>();
  const defaultList = list ?? lists.find((item) => item.is_system);
  const [confirmComplete, setConfirmComplete] = useState<TaskRow>();
  const [retryTask, setRetryTask] = useState<() => void>();
  const [pageRequestBase, setPageRequestBase] = useState(initialPage);
  const reloadedDate = useRef<number>(undefined);
  const results = useRef<HTMLDivElement>(null);
  const [extra, setExtra] = useState<{
    base: TaskRowsPage;
    pages: TaskRowsPage;
  }>();
  const page = extra?.base === initialPage ? extra.pages : undefined;
  const pageError =
    pageRequestBase === initialPage ? pageRequest.message : null;
  const invalidCursor = Boolean(
    pageError && pageRequest.code === "VALIDATION_ERROR",
  );
  const nextCursor = page ? page.next_cursor : initialPage?.next_cursor;
  const tasks = [
    ...new Map(
      [...(initialPage?.items ?? []), ...(page?.items ?? [])].map((task) => [
        task.id,
        task,
      ]),
    ).values(),
  ];
  const now = useDeadlineClock(asOf, tasks, nextLocalDate);
  const parsedView = planningViewSchema.safeParse(query.view);
  const view = parsedView.data;
  const canCreate = Boolean(list || view === "today" || view === "upcoming");
  const createdVisible = tasks.some((task) => task.id === created?.task.id);
  const completed = filters.status === "completed";
  const filtered = Boolean(
    filters.search ||
    filters.priority ||
    filters.list_id ||
    filters.date_from ||
    filters.date_to ||
    (filters.status !== (view === "completed" ? "completed" : "active") &&
      !(list && completed)),
  );
  const listNames = new Map(
    lists.map((item) => [item.id, item.is_system ? t("nav.inbox") : item.name]),
  );
  const emptyKey = filtered
    ? "empty.search"
    : view
      ? (`empty.${view}` as const)
      : completed
        ? "empty.completed"
        : list?.is_system
          ? "empty.inbox"
          : "empty.list";

  useEffect(() => {
    if (
      nextLocalDate &&
      now >= nextLocalDate &&
      reloadedDate.current !== nextLocalDate
    ) {
      reloadedDate.current = nextLocalDate;
      router.refresh();
    }
  }, [nextLocalDate, now, router]);

  function reload() {
    startNavigation(() => router.refresh());
  }

  useEffect(() => {
    if (!created || !createdVisible) return;
    const timer = window.setTimeout(() => setCreated(undefined), 5000);
    return () => window.clearTimeout(timer);
  }, [created, createdVisible]);

  function onCreated(task: Task, mode: "full" | "quick") {
    if (mode === "full") setCreating(false);
    if (recovered?.mode === mode) clearCreationDraft();
    setCreated({ task, mode });
    reload();
  }

  function withFilters(next: TaskFilters) {
    const params = taskQueryParams(next).toString();
    return params ? `${href}?${params}` : href;
  }

  function applyFilters(next: TaskFilters) {
    startNavigation(() => router.push(withFilters(next), { scroll: false }));
  }

  function openTask(id: string) {
    void detailsRequest.run(async () => {
      setRetryTask(() => () => openTask(id));
      const response = await sendApiRequest(`tasks/${id}`);
      setDetails(taskDetailsSchema.parse(await response.json()));
      setRetryTask(undefined);
    }, goToLogin);
  }

  function closeTask() {
    setDetails(undefined);
    if (initialDetails) router.replace(href);
  }

  function loadMore() {
    if (!nextCursor || !initialPage) return;
    void pageRequest.run(async () => {
      setPageRequestBase(initialPage);
      const params = taskQueryParams({ ...query, cursor: nextCursor });
      const result = taskCollectionPageSchema.parse(
        await (await sendApiRequest(`tasks?${params}`)).json(),
      );
      setExtra({
        base: initialPage,
        pages: {
          items: [
            ...(page?.items ?? []),
            ...result.items.map((task) => ({
              ...task,
              parent_title: result.parent_titles?.[task.parent_task_id ?? ""],
            })),
          ],
          next_cursor: result.next_cursor,
        },
      });
    }, goToLogin);
  }

  async function changeStatus(task: TaskRow, status: "todo" | "completed") {
    await sendApiRequest(`tasks/${task.id}`, "PATCH", { status }, task.version);
    setRetryTask(undefined);
    results.current?.focus({ preventScroll: true });
    reload();
    notice(status === "completed" ? "task.completed" : "task.reopened");
  }

  function toggleStatus(task: TaskRow) {
    void detailsRequest.run(async () => {
      setRetryTask(() => () => toggleStatus(task));
      if (task.status === "completed") {
        await changeStatus(task, "todo");
        return;
      }
      const response = await sendApiRequest(`tasks/${task.id}`);
      const current = taskDetailsSchema.parse(await response.json());
      if (current.task.version !== task.version) {
        throw new ApiRequestError(409, {
          code: "VERSION_CONFLICT",
          message_key: "error.versionConflict",
          params: {},
          fields: {},
        });
      }
      if (current.task_count > 1) setConfirmComplete(task);
      else await changeStatus(task, "completed");
    }, goToLogin);
  }

  function recoverRequest() {
    setRetryTask(undefined);
    void detailsRequest.run(async () => reload(), goToLogin);
  }

  const confirmation = created && (
    <div className="feedback workspace-create-feedback">
      <p role="status">
        {t("task.createdIn", {
          title: created.task.title,
          list: listNames.get(created.task.list_id) ?? t("task.currentList"),
        })}
      </p>
      {!navigating && !createdVisible && (
        <Link
          className="button"
          href={`/app/tasks/${created.task.id}`}
          prefetch={false}
        >
          {t("task.openCreated")}
        </Link>
      )}
    </div>
  );

  return (
    <div className="workspace-task-board">
      <div className="workspace-task-heading">
        <h1>
          {view
            ? t(`nav.${view}`)
            : list?.is_system
              ? t("nav.inbox")
              : list?.name}
        </h1>
        {canCreate && defaultList && (
          <button
            type="button"
            className="button button--primary workspace-create-button"
            ref={createLauncher}
            onClick={(event) => {
              event.currentTarget.focus();
              setCreating(true);
            }}
          >
            <Icon name="plus" />
            {t("task.create")}
          </button>
        )}
        {list && <ListActions list={list} />}
      </div>
      {created?.mode === "full" && confirmation}
      <TaskFilterForm
        filters={filters}
        lists={view ? lists : undefined}
        view={view}
        invalidFilters={failure === "validation"}
        pending={navigating}
        onApply={applyFilters}
        onClear={() => applyFilters({})}
      />
      {list && (
        <nav
          className="workspace-task-tabs"
          aria-label={t("task.filterByStatus")}
        >
          <Link
            href={withFilters({ ...filters, status: "active" })}
            prefetch={false}
            aria-current={filters.status === "active" ? "page" : undefined}
          >
            {t("task.active")}
          </Link>
          <Link
            href={withFilters({ ...filters, status: "completed" })}
            prefetch={false}
            aria-current={completed ? "page" : undefined}
          >
            {t("status.completed")}
          </Link>
        </nav>
      )}
      {(navigating || detailsRequest.pending || pageRequest.pending) && (
        <Feedback state={{ kind: "loading" }} />
      )}
      {failure === "load" && !navigating && (
        <Feedback state={{ kind: "error", recover: reload }} />
      )}
      {failure === "validation" && !navigating && (
        <div className="feedback feedback--error" role="alert">
          {t("search.invalidFilters")}
        </div>
      )}
      {detailsRequest.message && (
        <div className="feedback feedback--error" role="alert">
          <p>{detailsRequest.message}</p>
          {detailsRequest.code === "VERSION_CONFLICT" ||
          detailsRequest.code === "NOT_FOUND" ? (
            <button type="button" className="button" onClick={recoverRequest}>
              {t("common.reload")}
            </button>
          ) : (
            retryTask && (
              <button type="button" className="button" onClick={retryTask}>
                {t("common.retry")}
              </button>
            )
          )}
        </div>
      )}
      <div
        className="workspace-results muted"
        role="status"
        ref={results}
        tabIndex={-1}
      >
        {initialPage &&
          tasks.length > 0 &&
          t("search.results", { count: initialPage.total_count })}
      </div>
      {tasks.length ? (
        <ul className="workspace-task-rows">
          {tasks.map((task) => (
            <li key={task.id} className="workspace-task-row">
              <Link
                href={`/app/tasks/${task.id}`}
                prefetch={false}
                tabIndex={0}
                onClick={(event) => event.currentTarget.focus()}
                onNavigate={(event) => {
                  event.preventDefault();
                  if (!detailsRequest.pending && !navigating) openTask(task.id);
                }}
              >
                <span className="row-mark">
                  <Icon
                    name={task.status === "completed" ? "completed" : "task"}
                  />
                </span>
                <span className="workspace-task-row-content">
                  <span className="row-title">{task.title}</span>
                  {task.parent_title && (
                    <span className="row-meta">
                      {t("task.subtaskOf", { title: task.parent_title })}
                    </span>
                  )}
                  <span className="row-meta">
                    <span className="priority" data-priority={task.priority}>
                      {t(`priority.${task.priority}`)}
                    </span>
                    <span>{t(statusKeys[task.status])}</span>
                    {view && <span>{listNames.get(task.list_id)}</span>}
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
              <button
                type="button"
                className="button workspace-row-action"
                aria-disabled={
                  detailsRequest.pending || navigating || undefined
                }
                aria-label={t(
                  task.status === "completed"
                    ? "task.reopenNamed"
                    : "task.completeNamed",
                  { title: task.title },
                )}
                onClick={() => {
                  if (!detailsRequest.pending && !navigating)
                    toggleStatus(task);
                }}
              >
                {t(
                  task.status === "completed" ? "task.reopen" : "task.complete",
                )}
              </button>
            </li>
          ))}
        </ul>
      ) : initialPage && !navigating ? (
        <div className="workspace-empty">
          <span className="row-mark">
            <Icon name={completed ? "completed" : "inbox"} />
          </span>
          <p role="status">{t(emptyKey)}</p>
        </div>
      ) : null}
      {list && !completed && (
        <QuickTask
          list={list}
          title={quickTitle}
          restored={recovered?.mode === "quick"}
          setTitle={setQuickTitle}
          onExpired={() =>
            saveCreationDraft(ownerId, { mode: "quick", title: quickTitle })
          }
          onCreated={(task) => onCreated(task, "quick")}
        />
      )}
      {created?.mode === "quick" && confirmation}
      {pageError && !invalidCursor && (
        <p role="alert" className="account-error">
          {pageError}
        </p>
      )}
      {invalidCursor ? (
        <div className="feedback feedback--error">
          <p role="alert">{t("error.invalidCursor")}</p>
          <button
            type="button"
            className="button"
            onClick={() =>
              void pageRequest.run(async () => reload(), goToLogin)
            }
          >
            {t("common.reload")}
          </button>
        </div>
      ) : (
        nextCursor && (
          <button
            type="button"
            className="button workspace-load-more"
            onClick={loadMore}
            disabled={pageRequest.pending || navigating}
          >
            {t(
              pageRequest.pending
                ? "common.loading"
                : pageError
                  ? "common.retry"
                  : "common.loadMore",
            )}
          </button>
        )
      )}
      {canCreate && (creating || restoredDraft) && defaultList && (
        <TaskCreate
          lists={lists}
          initialListId={defaultList.id}
          initialDate={view === "today" ? (todayDate ?? null) : null}
          timezone={timezone}
          upcoming={view === "upcoming"}
          launcher={createLauncher}
          restoredDraft={restoredDraft}
          onExpired={(draft) =>
            saveCreationDraft(ownerId, { mode: "full", draft })
          }
          onClose={() => {
            setCreating(false);
            if (restoredDraft) clearCreationDraft();
          }}
          onCreated={(task) => onCreated(task, "full")}
        />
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
      {confirmComplete && (
        <TaskCompletionDialog
          onDismiss={() => setConfirmComplete(undefined)}
          onComplete={() => {
            const task = confirmComplete;
            setConfirmComplete(undefined);
            void detailsRequest.run(
              () => changeStatus(task, "completed"),
              goToLogin,
            );
          }}
        />
      )}
    </div>
  );
}

function QuickTask({
  title,
  restored,
  setTitle,
  onExpired,
  list,
  onCreated,
}: {
  title: string;
  restored: boolean;
  setTitle: (value: string) => void;
  onExpired: () => void;
  list: CountedList;
  onCreated: (task: Task) => void;
}) {
  const { t } = useLanguage();
  const hydrated = useHydrated();
  const goToLogin = useLoginRedirect();
  const input = useRef<HTMLInputElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const { run, pending, message, fields } = useApiRequest();
  const [tried, setTried] = useState(false);
  const [expansion, setExpansion] = useState<boolean>();
  const expanded = expansion ?? restored;
  const error = taskTitleError(title);

  useEffect(() => {
    if (!hydrated) return;
    if (expanded) input.current?.focus();
    else if (expansion === false) launcher.current?.focus();
  }, [expanded, expansion, hydrated]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (error) {
      setTried(true);
      input.current?.focus();
      return;
    }
    void run(
      async () => {
        const response = await sendApiRequest("tasks", "POST", {
          title,
          list_id: list.id,
        }).catch((failure: unknown) => {
          if (failure instanceof ApiRequestError && failure.detail.fields.title)
            input.current?.focus();
          throw failure;
        });
        const task = taskSchema.parse(await response.json());
        setExpansion(true);
        setTitle("");
        setTried(false);
        input.current?.focus();
        onCreated(task);
      },
      () => {
        onExpired();
        goToLogin();
      },
    );
  }

  if (!expanded) {
    return (
      <button
        type="button"
        className="workspace-quick-launcher"
        ref={launcher}
        aria-label={t("task.quickAddTo", {
          list: list.is_system ? t("nav.inbox") : list.name,
        })}
        disabled={!hydrated}
        onClick={() => setExpansion(true)}
      >
        <span>
          <Icon name="plus" />
        </span>
      </button>
    );
  }

  return (
    <form
      className="workspace-quick-task"
      onSubmit={submit}
      noValidate
      aria-busy={!hydrated || pending || undefined}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !pending) {
          event.preventDefault();
          setExpansion(false);
        }
      }}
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
              ref={input}
              value={title}
              required
              disabled={!hydrated}
              readOnly={pending}
              onChange={(event) => setTitle(event.target.value)}
            />
          )}
        </Field>
        <button
          type="submit"
          className="button button--primary workspace-quick-save"
          aria-label={t("task.quickSave")}
          disabled={!hydrated || pending}
        >
          {pending ? (
            <span className="loading-indicator" aria-hidden="true" />
          ) : (
            <Icon name="check" />
          )}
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
