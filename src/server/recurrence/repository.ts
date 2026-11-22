import "server-only";
import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import type {
  RecurrenceCreate,
  RecurrenceSeries,
} from "../../contracts/recurrence.ts";
import type { Task } from "../../contracts/resources.ts";
import { ApiError } from "../api/errors.ts";

export type SeriesRow = {
  id: string;
  list_id: string;
  template_title: string;
  template_description: string | null;
  template_priority: Task["priority"];
  template_due_time: string | null;
  timezone: string;
  interval_weeks: number;
  weekdays: number[];
  start_date: string;
  anchor_week_start: string;
  last_generated_slot: string | null;
  last_generated_due_boundary_utc: Date | null;
  schedule_revision: number;
  version: number;
};

export function weeklyRule(row: SeriesRow) {
  return {
    frequency: "weekly" as const,
    interval_weeks: row.interval_weeks,
    weekdays: row.weekdays,
  };
}

export async function findSeries(
  db: Pool | PoolClient,
  owner: string,
  id: string,
) {
  const {
    rows: [row],
  } = await db.query<SeriesRow>(
    `SELECT id, list_id, template_title, template_description, template_priority,
       to_char(template_due_time, 'HH24:MI') AS template_due_time, timezone,
       interval_weeks, weekdays, start_date::text, anchor_week_start::text,
       last_generated_slot::text, last_generated_due_boundary_utc, schedule_revision, version
     FROM app.recurrence_series
     WHERE user_id = $1 AND id = $2 AND frequency = 'weekly' AND cancelled_at IS NULL`,
    [owner, id],
  );
  if (!row) throw new ApiError("NOT_FOUND");
  return row;
}

export async function readSeries(
  db: PoolClient,
  owner: string,
  row: SeriesRow,
): Promise<RecurrenceSeries> {
  const { rows } = await db.query<{
    id: string;
    parent_template_id: string | null;
    title: string;
    description: string | null;
    priority: Task["priority"];
  }>(
    `WITH RECURSIVE tree AS (
       SELECT id, parent_template_id, title, description, priority, ARRAY[position] AS path
       FROM app.recurrence_template_subtasks
       WHERE user_id = $1 AND series_id = $2 AND parent_template_id IS NULL
       UNION ALL
       SELECT c.id, c.parent_template_id, c.title, c.description, c.priority, p.path || c.position
       FROM app.recurrence_template_subtasks c JOIN tree p ON p.id = c.parent_template_id
       WHERE c.user_id = $1 AND c.series_id = $2
     )
     SELECT id, parent_template_id, title, description, priority FROM tree ORDER BY path`,
    [owner, row.id],
  );
  const indexes = new Map(rows.map(({ id }, index) => [id, index]));
  if (!row.last_generated_slot)
    throw new Error("Weekly series has no initial slot");
  return {
    id: row.id,
    list_id: row.list_id,
    timezone: row.timezone,
    start_date: row.start_date,
    last_generated_date: row.last_generated_slot,
    rule: weeklyRule(row),
    template: {
      title: row.template_title,
      description: row.template_description,
      priority: row.template_priority,
      due_time: row.template_due_time,
    },
    template_subtasks: rows.map((item) => ({
      title: item.title,
      description: item.description,
      priority: item.priority,
      parent_index: item.parent_template_id
        ? indexes.get(item.parent_template_id)
        : null,
    })),
    schedule_revision: row.schedule_revision,
    version: row.version,
  };
}

export async function replaceTemplateSubtasks(
  db: PoolClient,
  owner: string,
  series: Pick<SeriesRow, "id" | "list_id">,
  subtasks: NonNullable<RecurrenceCreate["template_subtasks"]>,
) {
  await db.query(
    "DELETE FROM app.recurrence_template_subtasks WHERE user_id = $1 AND series_id = $2",
    [owner, series.id],
  );
  if (!subtasks.length) return;
  const ids = subtasks.map(() => randomUUID());
  const rows = subtasks.map((item, position) => ({
    id: ids[position],
    parent_id: item.parent_index == null ? null : ids[item.parent_index],
    title: item.title,
    description: item.description ?? null,
    priority: item.priority ?? "medium",
    position,
  }));
  await db.query(
    `INSERT INTO app.recurrence_template_subtasks
       (id, user_id, list_id, series_id, parent_template_id, title, description, priority, position)
     SELECT id, $1, $2, $3, parent_id, title, description, priority, position
     FROM jsonb_to_recordset($4::jsonb)
       AS t(id uuid, parent_id uuid, title text, description text, priority text, position int)`,
    [owner, series.list_id, series.id, JSON.stringify(rows)],
  );
}

export async function queueSeries(
  db: PoolClient,
  owner: string,
  series: SeriesRow,
  boundary: Date,
) {
  await db.query(
    `INSERT INTO app.notification_jobs
       (id, user_id, list_id, series_id, kind, schedule_revision, scheduled_for_utc, next_attempt_at)
     VALUES ($1, $2, $3, $4, 'recurrence', $5, $6, $6)`,
    [
      randomUUID(),
      owner,
      series.list_id,
      series.id,
      series.schedule_revision,
      boundary,
    ],
  );
}

export async function cancelSeriesJobs(
  db: PoolClient,
  owner: string,
  id: string,
) {
  await db.query(
    `UPDATE app.notification_jobs SET status = 'cancelled', lease_token = NULL, lease_until = NULL
     WHERE user_id = $1 AND series_id = $2 AND kind = 'recurrence' AND status IN ('pending', 'processing')`,
    [owner, id],
  );
}
