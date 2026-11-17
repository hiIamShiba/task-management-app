import "server-only";
import type { Pool, PoolClient } from "pg";
import { taskSchema, type Task } from "../../contracts/resources.ts";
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

export async function renameOwnedTask(
  db: PoolClient,
  ownerId: string,
  taskId: string,
  title: string,
): Promise<Task> {
  const { rows } = await db.query<TaskRow>(
    `UPDATE app.tasks SET title = $3 WHERE user_id = $1 AND id = $2 RETURNING ${columns}`,
    [ownerId, taskId, title],
  );
  if (!rows[0]) throw new ApiError("NOT_FOUND");
  return toTask(rows[0]);
}
