import "server-only";
import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import {
  taskSchema,
  type Task,
  type TaskPatch,
  type TaskCreate,
  type TaskCollectionQuery,
} from "../../contracts/resources.ts";
import { ApiError } from "../api/errors.ts";

type Queryable = Pool | PoolClient;
type TaskRow = Omit<
  Task,
  "created_at" | "updated_at" | "completed_at" | "due_at_utc"
> & {
  created_at: Date;
  updated_at: Date;
  completed_at: Date | null;
  due_at_utc: Date | null;
};
const columns = `id, list_id, parent_task_id, title, description, priority, status,
  due_date::text, to_char(due_time, 'HH24:MI') AS due_time, due_timezone, due_at_utc,
  completed_at, version, created_at, updated_at`;
function toTask(row: TaskRow): Task {
  return taskSchema.parse({
    ...row,
    created_at: row.created_at.toISOString(),
    updated_at: row.updated_at.toISOString(),
    completed_at: row.completed_at?.toISOString() ?? null,
    due_at_utc: row.due_at_utc?.toISOString() ?? null,
  });
}

export async function findOwnedTask(
  db: Queryable,
  ownerId: string,
  taskId: string,
): Promise<Task> {
  const { rows } = await db.query<TaskRow>(
    `SELECT ${columns} FROM app.tasks WHERE user_id = $1 AND id = $2`,
    [ownerId, taskId],
  );
  if (!rows[0]) throw new ApiError("NOT_FOUND");
  return toTask(rows[0]);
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
) {
  const {
    rows: [row],
  } = await db.query<TaskRow & { task_count: number }>(
    `${subtree}
    SELECT ${columns}, (SELECT count(*)::int FROM subtree) AS task_count
    FROM app.tasks WHERE user_id = $1 AND id = $2`,
    [ownerId, taskId],
  );
  if (!row) throw new ApiError("NOT_FOUND");
  const { task_count, ...task } = row;
  return { task: toTask(task), task_count };
}

export async function findOwnedTaskPage(
  db: Queryable,
  ownerId: string,
  listId: string | null,
  status: TaskCollectionQuery["status"],
  limit: number,
  after: { createdAt: string; id: string } | null,
) {
  const { rows } = await db.query<TaskRow & { cursor_time: string }>(
    `SELECT ${columns},
       to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time
     FROM app.tasks
     WHERE user_id = $1 AND ($2::uuid IS NULL OR list_id = $2)
       AND ($3::text = 'all' OR ($3 = 'active' AND status <> 'completed') OR status = $3)
       AND ($4::timestamptz IS NULL OR (created_at, id) < ($4, $5::uuid))
     ORDER BY created_at DESC, id DESC
     LIMIT $6`,
    [
      ownerId,
      listId,
      status,
      after?.createdAt ?? null,
      after?.id ?? null,
      limit + 1,
    ],
  );
  const items = rows.slice(0, limit).map(({ cursor_time, ...task }) => ({
    task: toTask(task),
    cursorTime: cursor_time,
  }));
  return { items, hasMore: rows.length > limit };
}

export async function insertOwnedTask(
  db: PoolClient,
  ownerId: string,
  listId: string,
  input: TaskCreate,
) {
  const {
    rows: [row],
  } = await db.query<TaskRow>(
    `INSERT INTO app.tasks (id, user_id, list_id, title, description, priority, status, completed_at)
     VALUES ($1, $2, $3, $4, $5, COALESCE($6, 'medium'), COALESCE($7, 'todo'),
       CASE WHEN $7 = 'completed' THEN transaction_timestamp() END)
     RETURNING ${columns}`,
    [
      randomUUID(),
      ownerId,
      listId,
      input.title,
      input.description ?? null,
      input.priority ?? null,
      input.status ?? null,
    ],
  );
  return toTask(row);
}

export async function editOwnedTask(
  db: PoolClient,
  ownerId: string,
  current: Task,
  patch: TaskPatch,
): Promise<Task> {
  const listId = patch.list_id ?? current.list_id;
  const status = patch.status ?? current.status;
  if (listId !== current.list_id && current.parent_task_id)
    throw new ApiError("VALIDATION_ERROR", {
      list_id: { message_key: "error.invalidField", params: {} },
    });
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
    ],
  );
  return toTask(row);
}
