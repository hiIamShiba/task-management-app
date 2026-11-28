import "server-only";
import {
  taskFiltersSchema,
  type PlanningView,
  type TaskCollectionQuery,
  type TaskFilters,
} from "../../contracts/resources.ts";
import { ApiError } from "../api/errors.ts";
import { getPool } from "../db/pool.ts";
import { systemClock } from "../ports.ts";
import { createListService } from "./lists.ts";
import { createTaskService } from "./tasks.ts";

export async function loadWorkspaceLists(owner: string) {
  return (await createListService(await getPool()).collection(owner)).items;
}

export type WorkspaceKind = "inbox" | "lists" | "tasks" | PlanningView;

export async function loadTaskWorkspace(
  owner: string,
  kind: WorkspaceKind,
  id: string | undefined,
  params: Record<string, string | string[] | undefined>,
  asOf = systemClock.now(),
) {
  const pool = await getPool();
  const tasks = createTaskService(pool, undefined, undefined, undefined, {
    now: () => asOf,
  });
  const [lists, details] = await Promise.all([
    createListService(pool)
      .collection(owner)
      .then(({ items }) => items),
    kind === "tasks" && id ? tasks.details(owner, id) : undefined,
  ]);
  const listId = kind === "lists" ? id?.toLowerCase() : details?.task.list_id;
  const scopedToList = kind === "inbox" || kind === "lists" || kind === "tasks";
  const list = scopedToList
    ? lists.find((item) => (listId ? item.id === listId : item.is_system))
    : undefined;
  if (scopedToList && !list) throw new ApiError("NOT_FOUND");

  const parsed = taskFiltersSchema.safeParse(params);
  const view = scopedToList ? (list?.is_system ? "inbox" : undefined) : kind;
  const plannedDay = view === "today" || view === "upcoming";
  const requested = parsed.data?.list_id?.toLowerCase();
  const valid =
    parsed.success &&
    (!requested ||
      (!scopedToList && lists.some(({ id }) => id === requested))) &&
    (!plannedDay || parsed.data?.status !== "completed");
  const submitted = parsed.data ?? {};
  const sort =
    submitted.sort ??
    (plannedDay || view === "overdue" ? "due_date" : "created_at");
  const status =
    view === "completed"
      ? "completed"
      : plannedDay &&
          (submitted.status === "all" || submitted.status === "completed")
        ? "active"
        : (submitted.status ??
          (details?.task.status === "completed" ? "completed" : "active"));
  const filters: TaskFilters = {
    ...submitted,
    list_id: requested,
    sort,
    order: submitted.order ?? (sort === "due_date" ? "asc" : "desc"),
    status,
  };
  const query: TaskCollectionQuery = {
    ...filters,
    ...(list && !list.is_system ? { list_id: list.id } : {}),
    view,
    limit: 50,
    include_parent_titles: "true",
  };
  const base = { lists, list, details, filters, query };
  if (!valid) return { ...base, failure: "validation" as const, page: null };
  try {
    return {
      ...base,
      page: await tasks.collection(owner, query),
      failure: undefined,
    };
  } catch (error) {
    if (error instanceof ApiError && error.code === "NOT_FOUND" && scopedToList)
      throw error;
    return { ...base, failure: "load" as const, page: null };
  }
}
