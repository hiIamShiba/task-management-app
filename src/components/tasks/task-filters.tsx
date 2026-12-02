"use client";

import {
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { Field } from "@/components/shell/feedback";
import { useHydrated } from "@/components/shell/use-hydrated";
import {
  prioritySchema,
  taskCollectionStatusSchema,
  taskFiltersSchema,
  taskSortSchema,
  type CountedList,
  type PlanningView,
  type TaskFilters,
} from "@/contracts/resources";
import { formatCalendarDate } from "@/messages/format";
import { useLanguage } from "@/messages/provider";
import { statusKeys, taskQueryParams } from "./task-copy";

const sortKeys = {
  due_date: "search.byDue",
  priority: "search.byPriority",
  created_at: "search.byCreated",
} as const;

export function TaskFilterForm({
  filters,
  lists,
  view,
  showSort = true,
  invalidFilters = false,
  pending,
  onApply,
  onClear,
}: {
  filters: TaskFilters;
  lists?: CountedList[];
  view?: PlanningView;
  showSort?: boolean;
  invalidFilters?: boolean;
  pending: boolean;
  onApply: (filters: TaskFilters) => void;
  onClear: () => void;
}) {
  const { locale, t } = useLanguage();
  const hydrated = useHydrated();
  const key = taskQueryParams(filters).toString();
  const [form, setForm] = useState({ key, filters });
  const [open, setOpen] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  if (form.key !== key) {
    setForm({ key, filters });
    setInvalid(false);
  }
  const draft = form.filters;
  const onlyActive = view === "today" || view === "upcoming";

  function closePopover() {
    setForm({ key, filters });
    setInvalid(false);
    setOpen(false);
  }

  const onOutsidePointerDown = useEffectEvent(() => {
    closePopover();
  });

  const onEscape = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    if (document.querySelector("dialog[open]")) return;
    event.preventDefault();
    const active = document.activeElement;
    const shouldReturnFocus =
      !active ||
      active === document.body ||
      Boolean(containerRef.current?.contains(active));
    closePopover();
    if (shouldReturnFocus) triggerRef.current?.focus();
  });

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (
        containerRef.current &&
        event.target instanceof Node &&
        !containerRef.current.contains(event.target)
      ) {
        onOutsidePointerDown();
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      onEscape(event);
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const defaultStatus = !showSort
    ? "all"
    : view === "completed"
      ? "completed"
      : "active";
  const defaultSort =
    view === "today" || view === "upcoming" || view === "overdue"
      ? "due_date"
      : "created_at";
  const defaultOrder = defaultSort === "due_date" ? "asc" : "desc";

  const activeSummary: string[] = [];
  const appliedSearch = filters.search?.trim();
  if (appliedSearch) {
    activeSummary.push(`${t("search.label")}: ${appliedSearch}`);
  }
  const appliedStatus = filters.status ?? defaultStatus;
  if (view !== "completed" && appliedStatus !== defaultStatus) {
    const statusLabel =
      appliedStatus === "all"
        ? t("search.anyStatus")
        : appliedStatus === "active"
          ? t("task.active")
          : t(statusKeys[appliedStatus]);
    activeSummary.push(`${t("task.status")}: ${statusLabel}`);
  }
  if (filters.priority) {
    activeSummary.push(
      `${t("task.priority")}: ${t(`priority.${filters.priority}`)}`,
    );
  }
  if (lists && filters.list_id) {
    const selectedList = lists.find((list) => list.id === filters.list_id);
    if (selectedList) {
      activeSummary.push(
        `${t("task.list")}: ${selectedList.is_system ? t("nav.inbox") : selectedList.name}`,
      );
    }
  }
  if (filters.date_from && filters.date_to) {
    const formattedFrom = formatCalendarDate(locale, filters.date_from);
    activeSummary.push(
      filters.date_from === filters.date_to
        ? formattedFrom
        : `${formattedFrom} – ${formatCalendarDate(locale, filters.date_to)}`,
    );
  } else if (filters.date_from) {
    activeSummary.push(
      `${t("search.dateFrom")}: ${formatCalendarDate(locale, filters.date_from)}`,
    );
  } else if (filters.date_to) {
    activeSummary.push(
      `${t("search.dateTo")}: ${formatCalendarDate(locale, filters.date_to)}`,
    );
  }
  const appliedSort = filters.sort ?? defaultSort;
  const appliedOrder = filters.order ?? defaultOrder;
  if (
    showSort &&
    (appliedSort !== defaultSort || appliedOrder !== defaultOrder)
  ) {
    const orderLabel = t(
      appliedOrder === "asc" ? "search.ascending" : "search.descending",
    );
    activeSummary.push(
      `${t("search.sort")}: ${t(sortKeys[appliedSort])} (${orderLabel})`,
    );
  }
  const hasActive = activeSummary.length > 0;
  const summaryText = hasActive ? activeSummary.join(" · ") : t("filter.none");

  function change(patch: TaskFilters) {
    setForm({ key, filters: { ...draft, ...patch } });
    setInvalid(false);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = taskFiltersSchema.safeParse({
      ...draft,
      search: undefined,
    });
    if (!next.success) {
      setInvalid(true);
      return;
    }
    setOpen(false);
    onApply(next.data);
  }

  function clearAll() {
    setForm({ key, filters });
    setInvalid(false);
    setOpen(false);
    onClear();
  }

  return (
    <div
      ref={containerRef}
      className="workspace-filter"
      inert={!hydrated || undefined}
      aria-busy={!hydrated || pending || undefined}
      aria-disabled={!hydrated || undefined}
    >
      <div className="workspace-filter-bar">
        <button
          ref={triggerRef}
          type="button"
          className="button workspace-filter-trigger"
          aria-expanded={open}
          aria-controls={panelId}
          disabled={!hydrated}
          onClick={() => {
            if (open) closePopover();
            else setOpen(true);
          }}
        >
          <span className="workspace-filter-label">{t("search.filters")}</span>
          <span
            className="workspace-filter-value"
            data-active={hasActive || undefined}
          >
            {summaryText}
          </span>
        </button>
        {(hasActive || invalidFilters) && (
          <button
            type="button"
            className="button workspace-filter-clear"
            disabled={!hydrated || pending}
            onClick={clearAll}
          >
            {t("search.clear")}
          </button>
        )}
      </div>
      <form
        id={panelId}
        className="workspace-filter-panel"
        aria-label={t("search.filters")}
        hidden={!open}
        onSubmit={submit}
      >
        <div className="workspace-filter-fields">
          {view !== "completed" && (
            <Field label={t("task.status")}>
              {(props) => (
                <select
                  {...props}
                  value={draft.status}
                  onChange={(event) =>
                    change({
                      status: taskCollectionStatusSchema.parse(
                        event.currentTarget.value,
                      ),
                    })
                  }
                >
                  {!onlyActive && (
                    <option value="all">{t("search.anyStatus")}</option>
                  )}
                  <option value="active">{t("task.active")}</option>
                  {(
                    [
                      "todo",
                      "in_progress",
                      ...(onlyActive ? [] : ["completed" as const]),
                    ] as const
                  ).map((status) => (
                    <option key={status} value={status}>
                      {t(statusKeys[status])}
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
                value={draft.priority ?? ""}
                onChange={(event) =>
                  change({
                    priority: event.currentTarget.value
                      ? prioritySchema.parse(event.currentTarget.value)
                      : undefined,
                  })
                }
              >
                <option value="">{t("search.anyPriority")}</option>
                {prioritySchema.options.map((priority) => (
                  <option key={priority} value={priority}>
                    {t(`priority.${priority}`)}
                  </option>
                ))}
              </select>
            )}
          </Field>
          {lists && (
            <Field label={t("task.list")}>
              {(props) => (
                <select
                  {...props}
                  value={draft.list_id ?? ""}
                  onChange={(event) =>
                    change({ list_id: event.currentTarget.value || undefined })
                  }
                >
                  <option value="">{t("search.anyList")}</option>
                  {lists.map((list) => (
                    <option key={list.id} value={list.id}>
                      {list.is_system ? t("nav.inbox") : list.name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          )}
          <Field label={t("search.dateFrom")}>
            {(props) => (
              <input
                {...props}
                type="date"
                min="0001-01-01"
                max="9999-12-31"
                value={draft.date_from ?? ""}
                onChange={(event) =>
                  change({ date_from: event.currentTarget.value || undefined })
                }
              />
            )}
          </Field>
          <Field
            label={t("search.dateTo")}
            error={invalid ? t("search.invalidDates") : undefined}
          >
            {(props) => (
              <input
                {...props}
                type="date"
                min="0001-01-01"
                max="9999-12-31"
                value={draft.date_to ?? ""}
                onChange={(event) =>
                  change({ date_to: event.currentTarget.value || undefined })
                }
              />
            )}
          </Field>
          {showSort && (
            <>
              <Field label={t("search.sort")}>
                {(props) => (
                  <select
                    {...props}
                    value={draft.sort}
                    onChange={(event) => {
                      const sort = taskSortSchema.parse(
                        event.currentTarget.value,
                      );
                      change({
                        sort,
                        order: sort === "due_date" ? "asc" : "desc",
                      });
                    }}
                  >
                    {taskSortSchema.options.map((sort) => (
                      <option key={sort} value={sort}>
                        {t(sortKeys[sort])}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field label={t("search.order")}>
                {(props) => (
                  <select
                    {...props}
                    value={draft.order}
                    onChange={(event) =>
                      change({
                        order:
                          event.currentTarget.value === "asc" ? "asc" : "desc",
                      })
                    }
                  >
                    <option value="asc">{t("search.ascending")}</option>
                    <option value="desc">{t("search.descending")}</option>
                  </select>
                )}
              </Field>
            </>
          )}
        </div>
        <div className="actions workspace-filter-actions">
          <button
            type="submit"
            className="button button--primary"
            disabled={pending}
          >
            {t("search.apply")}
          </button>
          <button
            type="button"
            className="button"
            disabled={pending}
            onClick={clearAll}
          >
            {t("search.clear")}
          </button>
        </div>
      </form>
    </div>
  );
}
