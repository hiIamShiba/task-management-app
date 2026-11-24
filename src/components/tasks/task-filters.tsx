"use client";

import { useId, useState, type FormEvent } from "react";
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
  pending,
  onApply,
  onClear,
}: {
  filters: TaskFilters;
  lists?: CountedList[];
  view?: PlanningView;
  showSort?: boolean;
  pending: boolean;
  onApply: (filters: TaskFilters) => void;
  onClear: () => void;
}) {
  const { t } = useLanguage();
  const hydrated = useHydrated();
  const key = taskQueryParams(filters).toString();
  const [form, setForm] = useState({ key, filters });
  const [searchOpen, setSearchOpen] = useState(Boolean(filters.search));
  const [filtersOpen, setFiltersOpen] = useState(
    Boolean(
      (!showSort && filters.status && filters.status !== "all") ||
      filters.priority ||
      filters.list_id ||
      filters.date_from ||
      filters.date_to,
    ),
  );
  const [invalid, setInvalid] = useState(false);
  const searchId = useId();
  const filtersId = useId();
  if (form.key !== key) {
    setForm({ key, filters });
    setInvalid(false);
  }
  const draft = form.filters;
  const onlyActive = view === "today" || view === "upcoming";

  function change(patch: TaskFilters) {
    setForm({ key, filters: { ...draft, ...patch } });
    setInvalid(false);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = taskFiltersSchema.safeParse({
      ...draft,
      search: draft.search?.trim() || undefined,
    });
    if (!next.success) {
      setInvalid(true);
      setFiltersOpen(true);
      return;
    }
    onApply(next.data);
  }

  return (
    <form
      className="workspace-discovery"
      role="search"
      aria-label={t("search.label")}
      onSubmit={submit}
      inert={!hydrated || undefined}
      aria-busy={!hydrated || pending || undefined}
      aria-disabled={!hydrated || undefined}
    >
      <div className="workspace-discovery-main">
        <button
          type="button"
          className="button workspace-discovery-toggle"
          aria-expanded={searchOpen}
          aria-controls={searchId}
          onClick={() => setSearchOpen(!searchOpen)}
        >
          {t("search.label")}
        </button>
        <div
          id={searchId}
          className="workspace-discovery-search"
          data-expanded={searchOpen}
        >
          <Field label={t("search.label")}>
            {(props) => (
              <input
                {...props}
                type="search"
                maxLength={200}
                value={draft.search ?? ""}
                onChange={(event) =>
                  change({ search: event.currentTarget.value })
                }
              />
            )}
          </Field>
        </div>
        {showSort && (
          <div className="workspace-discovery-sort">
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
          </div>
        )}
      </div>
      <button
        type="button"
        className="button workspace-discovery-toggle"
        aria-expanded={filtersOpen}
        aria-controls={filtersId}
        onClick={() => setFiltersOpen(!filtersOpen)}
      >
        {t("search.filters")}
      </button>
      <div
        id={filtersId}
        className="workspace-discovery-filters"
        data-expanded={filtersOpen}
      >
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
      </div>
      <div className="actions workspace-discovery-actions">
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
          onClick={() => {
            setForm({ key, filters });
            setInvalid(false);
            onClear();
          }}
        >
          {t("search.clear")}
        </button>
      </div>
    </form>
  );
}
