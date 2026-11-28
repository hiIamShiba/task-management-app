import "server-only";
import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import {
  taskSchema,
  type DashboardCounts,
  type DashboardQuery,
  type Task,
  type TaskPatch,
  type TaskCreate,
  type TaskCollectionQuery,
} from "../../contracts/resources.ts";
import { ApiError } from "../api/errors.ts";
import type { Calendar } from "../ports.ts";
import { calendar } from "../calendar.ts";
import { resolveDeadline } from "../services/deadlines.ts";
import {
  planTaskReminders,
  replaceTaskReminders,
  resolveReminderOffsets,
} from "../services/reminders.ts";

type Queryable = Pool | PoolClient;
type TaskRow = Omit<
  Task,
  | "created_at"
  | "updated_at"
  | "completed_at"
  | "due_at_utc"
  | "due_boundary_utc"
> & {
  calendar_zone: string | null;
  created_at: Date;
  updated_at: Date;
  completed_at: Date | null;
  due_at_utc: Date | null;
};
const columns = `id, list_id, parent_task_id, title, description, priority, status,
  due_date::text, to_char(due_time, 'HH24:MI') AS due_time, due_timezone, due_at_utc,
  CASE WHEN due_date IS NOT NULL AND due_time IS NULL THEN
    COALESCE(scheduled_timezone, (SELECT timezone FROM app.users WHERE id = tasks.user_id)) END AS calendar_zone,
  completed_at, reminder_offsets_minutes, version, created_at, updated_at`;
const cursorTime = `to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
function toTask({ calendar_zone, ...row }: TaskRow, adapter: Calendar): Task {
  const instant = row.due_at_utc?.toISOString() ?? null;
  return taskSchema.parse({
    ...row,
    created_at: row.created_at.toISOString(),
    updated_at: row.updated_at.toISOString(),
    completed_at: row.completed_at?.toISOString() ?? null,
    due_at_utc: instant,
    due_boundary_utc:
      row.due_date && calendar_zone
        ? adapter.endOfDate(row.due_date, calendar_zone)
        : instant,
  });
}

export async function findOwnedTask(
  db: Queryable,
  ownerId: string,
  taskId: string,
  adapter = calendar,
): Promise<Task> {
  const { rows } = await db.query<TaskRow>(
    `SELECT ${columns} FROM app.tasks WHERE user_id = $1 AND id = $2`,
    [ownerId, taskId],
  );
  if (!rows[0]) throw new ApiError("NOT_FOUND");
  return toTask(rows[0], adapter);
}

// UNION also bounds traversal if older data contains a malformed parent cycle.
const subtree = `
  WITH RECURSIVE subtree(id) AS (
    SELECT id FROM app.tasks WHERE user_id = $1 AND id = $2
    UNION
    SELECT t.id FROM app.tasks t JOIN subtree s ON t.parent_task_id = s.id
    WHERE t.user_id = $1
  )`;

export async function findOwnedTaskDetails(
  db: Queryable,
  ownerId: string,
  taskId: string,
  adapter = calendar,
) {
  const {
    rows: [row],
  } = await db.query<
    TaskRow & {
      task_count: number;
      series_id: string | null;
      series_active: boolean;
      scheduled_timezone: string | null;
    }
  >(
    `${subtree}
    SELECT ${columns}, series_id, scheduled_timezone, (SELECT count(*)::int FROM subtree) AS task_count,
      EXISTS (SELECT FROM app.recurrence_series AS s WHERE s.id = tasks.series_id
        AND s.user_id = tasks.user_id AND s.cancelled_at IS NULL) AS series_active
    FROM app.tasks WHERE user_id = $1 AND id = $2`,
    [ownerId, taskId],
  );
  if (!row) throw new ApiError("NOT_FOUND");
  const { task_count, series_id, series_active, scheduled_timezone, ...task } =
    row;
  return {
    task: toTask(task, adapter),
    task_count,
    ...(series_id && scheduled_timezone
      ? {
          recurrence: {
            series_id,
            active: series_active,
            timezone: scheduled_timezone,
          },
        }
      : {}),
  };
}

export async function findOwnedSubtree(
  db: PoolClient,
  ownerId: string,
  taskId: string,
) {
  const { rows } = await db.query<{ id: string; status: Task["status"] }>(
    `${subtree}
     SELECT id, status FROM app.tasks WHERE user_id = $1
       AND id IN (SELECT id FROM subtree) ORDER BY id`,
    [ownerId, taskId],
  );
  return rows;
}

export async function readOccurrenceSchedule(
  db: PoolClient,
  ownerId: string,
  taskId: string,
) {
  const {
    rows: [schedule],
  } = await db.query<{ series_id: string | null; scheduled_timezone: string }>(
    `SELECT series_id, scheduled_timezone FROM app.tasks
     WHERE user_id = $1 AND id = $2 AND scheduled_local_date IS NOT NULL`,
    [ownerId, taskId],
  );
  return schedule;
}

type TaskPosition = { createdAt: string; id: string };

export async function findOwnedSubtaskPage(
  db: Queryable,
  ownerId: string,
  parentId: string,
  limit: number,
  after: TaskPosition | null,
  adapter = calendar,
) {
  const { rows } = await db.query<TaskRow & { cursor_time: string }>(
    `SELECT ${columns}, ${cursorTime} AS cursor_time
     FROM app.tasks
     WHERE user_id = $1 AND parent_task_id = $2
       AND ($3::timestamptz IS NULL OR (created_at, id) < ($3, $4::uuid))
     ORDER BY created_at DESC, id DESC
     LIMIT $5`,
    [ownerId, parentId, after?.createdAt ?? null, after?.id ?? null, limit + 1],
  );
  const items = rows.slice(0, limit).map(({ cursor_time, ...task }) => ({
    task: toTask(task, adapter),
    cursorTime: cursor_time,
  }));
  return { items, hasMore: rows.length > limit };
}

export type TaskQueryScope = {
  view: NonNullable<TaskCollectionQuery["view"]> | null;
  listId: string | null;
  today: string | null;
  status: NonNullable<TaskCollectionQuery["status"]>;
  priority: NonNullable<TaskCollectionQuery["priority"]> | null;
  search: string | null;
  dateFrom: string | null;
  dateTo: string | null;
  sort: NonNullable<TaskCollectionQuery["sort"]>;
  order: NonNullable<TaskCollectionQuery["order"]>;
};
export type TaskCollectionPosition = TaskPosition & {
  key: string | number | null;
};

const priorityRank = `CASE priority WHEN 'low' THEN 1 WHEN 'medium' THEN 2 WHEN 'high' THEN 3 ELSE 4 END`;
const activeTask = "status <> 'completed'";
const completedTask = "status = 'completed'";
const dateOnlyTask = "due_date IS NOT NULL AND due_time IS NULL";

type OverdueDeadline = { asOf: Date; timezone: string };

function timedOverdue(now: string) {
  return `due_at_utc <= ${now}::timestamptz`;
}

function dateOnlyOverdue(
  date: string,
  timezone: string,
  asOf: Date,
  adapter: Calendar,
) {
  return Date.parse(adapter.endOfDate(date, timezone)) <= asOf.getTime();
}

function taskPredicates(ownerId: string, filters: DashboardQuery) {
  const values: (string | number | null)[] = [ownerId];
  function bind(value: (typeof values)[number]) {
    return `$${values.push(value)}`;
  }
  const where = ["user_id = $1"];
  if (filters.list_id) where.push(`list_id = ${bind(filters.list_id)}`);
  if (filters.status === "active") where.push(activeTask);
  else if (filters.status && filters.status !== "all")
    where.push(`status = ${bind(filters.status)}`);
  if (filters.priority) where.push(`priority = ${bind(filters.priority)}`);
  if (filters.date_from)
    where.push(`due_date >= ${bind(filters.date_from)}::date`);
  if (filters.date_to) where.push(`due_date <= ${bind(filters.date_to)}::date`);
  if (filters.search) {
    const term = bind(filters.search);
    where.push(`(strpos(lower(title), lower(${term})) > 0
      OR strpos(lower(COALESCE(description, '')), lower(${term})) > 0)`);
  }
  return { bind, values, where };
}

export async function countOwnedDashboardTasks(
  db: Queryable,
  ownerId: string,
  filters: DashboardQuery,
  asOf: Date,
  timezone: string,
  adapter: Calendar,
): Promise<DashboardCounts> {
  const { bind, values, where } = taskPredicates(ownerId, filters);
  const now = bind(asOf.toISOString());
  // Bucket date-only tasks so their boundaries use the same calendar adapter
  // as task rows, including skipped dates and repeated midnights.
  const dateOnly = `${activeTask} AND ${dateOnlyTask}`;
  const { rows } = await db.query<
    DashboardCounts & {
      due_date: string | null;
      scheduled_timezone: string | null;
    }
  >(
    `SELECT CASE WHEN ${dateOnly} THEN due_date::text END AS due_date,
        CASE WHEN ${dateOnly} THEN scheduled_timezone END AS scheduled_timezone,
        count(*) FILTER (WHERE ${activeTask})::int AS active,
        count(*) FILTER (WHERE ${completedTask})::int AS completed,
        count(*) FILTER (WHERE ${activeTask} AND ${timedOverdue(now)})::int AS overdue
     FROM app.tasks WHERE ${where.join(" AND ")}
     GROUP BY 1, 2`,
    values,
  );
  const counts = { active: 0, completed: 0, overdue: 0 };
  for (const row of rows) {
    counts.active += row.active;
    counts.completed += row.completed;
    counts.overdue += row.overdue;
    if (
      row.due_date &&
      dateOnlyOverdue(
        row.due_date,
        row.scheduled_timezone ?? timezone,
        asOf,
        adapter,
      )
    )
      counts.overdue += row.active;
  }
  return counts;
}

export async function findOwnedTaskCollection(
  db: Queryable,
  ownerId: string,
  scope: TaskQueryScope,
  limit: number,
  after: TaskCollectionPosition | null,
  adapter = calendar,
  {
    overdue,
    includeParentTitles = false,
  }: { overdue?: OverdueDeadline; includeParentTitles?: boolean } = {},
) {
  const { bind, values, where } = taskPredicates(ownerId, {
    list_id: scope.listId ?? undefined,
    status: scope.status,
    priority: scope.priority ?? undefined,
    date_from: scope.dateFrom ?? undefined,
    date_to: scope.dateTo ?? undefined,
    search: scope.search ?? undefined,
  });
  if (scope.view === "completed") where.push(completedTask);
  if (scope.today) {
    where.push(activeTask);
    const comparison = scope.view === "today" ? "=" : ">";
    where.push(`due_date ${comparison} ${bind(scope.today)}::date`);
  }
  if (overdue) {
    where.push(activeTask);
    const zone = `COALESCE(scheduled_timezone, ${bind(overdue.timezone)}::text)`;
    // Resolve date-only boundaries with the same calendar as the Dashboard.
    // Filter in SQL before counting and paginating the matching task rows.
    const { rows: buckets } = await db.query<{ date: string; zone: string }>(
      `SELECT DISTINCT due_date::text AS date, ${zone} AS zone
       FROM app.tasks WHERE ${where.join(" AND ")} AND ${dateOnlyTask}`,
      values,
    );
    const dates = buckets.filter(({ date, zone }) =>
      dateOnlyOverdue(date, zone, overdue.asOf, adapter),
    );
    const timed = timedOverdue(bind(overdue.asOf.toISOString()));
    where.push(
      `(${timed} OR (${dateOnlyTask} AND (due_date, ${zone}) IN (
        SELECT boundary.date, boundary.zone
        FROM jsonb_to_recordset(${bind(JSON.stringify(dates))}::jsonb)
          AS boundary(date date, zone text)
      )))`,
    );
  }

  const dueSort = scope.sort === "due_date";
  const prioritySort = scope.sort === "priority";
  const sortKey = dueSort
    ? "tasks.due_date"
    : prioritySort
      ? priorityRank
      : null;
  // Every interpolated SQL expression/direction is chosen above or below from literals.
  const direction = scope.order === "asc" ? "ASC" : "DESC";
  if (after) {
    const comparison = direction === "ASC" ? ">" : "<";
    const time = bind(after.createdAt);
    const id = bind(after.id);
    const tie = `(created_at, id) ${comparison} (${time}::timestamptz, ${id}::uuid)`;
    if (!sortKey) where.push(tie);
    else if (dueSort && after.key === null)
      where.push(`tasks.due_date IS NULL AND ${tie}`);
    else {
      const key = bind(after.key);
      const afterKey = `(${sortKey}, created_at, id) ${comparison}
          (${key}::${dueSort ? "date" : "int"}, ${time}::timestamptz, ${id}::uuid)`;
      where.push(
        dueSort ? `(tasks.due_date IS NULL OR ${afterKey})` : afterKey,
      );
    }
  }
  const primaryOrder = sortKey
    ? `${sortKey} ${direction}${dueSort ? " NULLS LAST" : ""}, `
    : "";
  const parentTitle = includeParentTitles
    ? `(SELECT parent.title FROM app.tasks AS parent
        WHERE parent.id = tasks.parent_task_id
          AND parent.user_id = tasks.user_id AND parent.list_id = tasks.list_id)`
    : "NULL";
  const { rows } = await db.query<
    TaskRow & {
      cursor_time: string;
      cursor_key: TaskCollectionPosition["key"];
      total_count: number | null;
      parent_title: string | null;
    }
  >(
    `SELECT ${columns}, ${cursorTime} AS cursor_time,
       ${dueSort ? "tasks.due_date::text" : (sortKey ?? "NULL")} AS cursor_key,
       ${after ? "NULL" : "count(*) OVER ()::int"} AS total_count,
       ${parentTitle} AS parent_title
     FROM app.tasks
     WHERE ${where.join(" AND ")}
     ORDER BY ${primaryOrder}created_at ${direction}, id ${direction}
     LIMIT ${bind(limit + 1)}`,
    values,
  );
  const items = rows
    .slice(0, limit)
    .map(({ cursor_time, cursor_key, total_count, parent_title, ...task }) => ({
      task: toTask(task, adapter),
      position: { createdAt: cursor_time, id: task.id, key: cursor_key },
      totalCount: total_count,
      parentTitle: parent_title,
    }));
  return {
    items,
    hasMore: rows.length > limit,
    count: items[0]?.totalCount ?? 0,
  };
}

export async function insertOwnedTask(
  db: PoolClient,
  ownerId: string,
  listId: string,
  input: TaskCreate,
  adapter = calendar,
  parentId: string | null = null,
  occurrence?: {
    seriesId: string;
    date: string;
    timezone: string;
    boundary: string;
  },
) {
  const deadline = occurrence
    ? {
        due_date: occurrence.date,
        due_time: input.due_time ?? null,
        due_timezone: input.due_time ? occurrence.timezone : null,
        due_at_utc: input.due_time ? occurrence.boundary : null,
      }
    : await resolveDeadline(db, ownerId, input, adapter);
  const offsets = resolveReminderOffsets(
    input.reminder_offsets_minutes,
    deadline.due_time,
  );
  const {
    rows: [row],
  } = await db.query<TaskRow>(
    `INSERT INTO app.tasks (id, user_id, list_id, title, description, priority, status, completed_at,
      due_date, due_time, due_timezone, due_at_utc, parent_task_id,
      series_id, scheduled_local_date, scheduled_timezone, scheduled_due_boundary_utc, reminder_offsets_minutes)
     VALUES ($1, $2, $3, $4, $5, COALESCE($6, 'medium'), COALESCE($7, 'todo'),
       CASE WHEN $7 = 'completed' THEN transaction_timestamp() END, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
     RETURNING ${columns}`,
    [
      randomUUID(),
      ownerId,
      listId,
      input.title,
      input.description ?? null,
      input.priority ?? null,
      parentId ? null : (input.status ?? null),
      deadline.due_date,
      deadline.due_time,
      deadline.due_timezone,
      deadline.due_at_utc,
      parentId,
      occurrence?.seriesId ?? null,
      occurrence?.date ?? null,
      occurrence?.timezone ?? null,
      occurrence ? new Date(occurrence.boundary) : null,
      offsets,
    ],
  );
  if (offsets.length && row.status !== "completed")
    await planTaskReminders(db, ownerId, row.id);
  return toTask(row, adapter);
}

export async function editOwnedTask(
  db: PoolClient,
  ownerId: string,
  current: Task,
  patch: TaskPatch,
  adapter = calendar,
  scheduledTimezone?: string,
): Promise<Task> {
  const deadline = await resolveDeadline(
    db,
    ownerId,
    patch,
    adapter,
    current,
    scheduledTimezone,
  );
  const listId = patch.list_id ?? current.list_id;
  const status = patch.status ?? current.status;
  const offsets = resolveReminderOffsets(
    patch.reminder_offsets_minutes,
    deadline.due_time,
    current.reminder_offsets_minutes,
  );
  const completeDescendants = patch.status === "completed";
  if (listId !== current.list_id || completeDescendants) {
    // Update descendants in the same transaction and keep both ends of the composite FK consistent.
    if (listId !== current.list_id)
      await db.query(
        "SET CONSTRAINTS app.tasks_parent_task_id_user_id_list_id_fkey DEFERRED",
      );
    await db.query(
      `${subtree}
       UPDATE app.tasks SET list_id = $3,
         status = CASE WHEN $4::boolean THEN 'completed' ELSE status END,
         completed_at = CASE WHEN $4 THEN COALESCE(completed_at, transaction_timestamp()) ELSE completed_at END
       WHERE user_id = $1 AND id IN (SELECT id FROM subtree WHERE id <> $2)
         AND (list_id <> $3 OR ($4 AND status <> 'completed'))`,
      [ownerId, current.id, listId, completeDescendants],
    );
  }
  const {
    rows: [row],
  } = await db.query<TaskRow>(
    `UPDATE app.tasks SET list_id = $3, title = $4, description = $5, priority = $6, status = $7,
       due_date = $8, due_time = $9, due_timezone = $10,
       due_at_utc = CASE WHEN (due_date, due_time, due_timezone) IS DISTINCT FROM ($8::date, $9::time, $10::text)
         THEN $11::timestamptz ELSE due_at_utc END,
       parent_task_id = $12, reminder_offsets_minutes = $13,
       completed_at = CASE WHEN $7 = 'completed' THEN COALESCE(completed_at, transaction_timestamp()) END
     WHERE user_id = $1 AND id = $2 RETURNING ${columns}`,
    [
      ownerId,
      current.id,
      listId,
      patch.title ?? current.title,
      patch.description === undefined ? current.description : patch.description,
      patch.priority ?? current.priority,
      status,
      deadline.due_date,
      deadline.due_time,
      deadline.due_timezone,
      deadline.due_at_utc,
      patch.parent_task_id === undefined
        ? current.parent_task_id
        : patch.parent_task_id,
      offsets,
    ],
  );
  if (
    status !== "completed" &&
    (offsets.length || current.reminder_offsets_minutes.length) &&
    (current.status === "completed" ||
      current.due_date !== deadline.due_date ||
      current.due_time !== deadline.due_time ||
      current.due_timezone !== deadline.due_timezone ||
      current.reminder_offsets_minutes.join() !== offsets.join())
  )
    await replaceTaskReminders(db, ownerId, row.id);
  return toTask(row, adapter);
}
