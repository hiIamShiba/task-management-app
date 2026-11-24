import "server-only";
import type { PoolClient } from "pg";
import { recurrenceCalendar } from "../../recurrence/calendar.ts";
import { calendar } from "../calendar.ts";
import { insertOwnedTask } from "../repositories/tasks.ts";
import { findSeries, type SeriesRow } from "./repository.ts";
import type { AutomationHandlers } from "../automation/worker.ts";

const catchUpBatchMs = 500;

export function scheduledBoundary(series: SeriesRow, date: string) {
  const boundary = series.template_due_time
    ? calendar.resolve(date, series.template_due_time, series.timezone)
    : calendar.endOfDate(date, series.timezone);
  return series.template_due_time && !/^(?!0000)\d{4}-/.test(boundary)
    ? null
    : boundary;
}

export async function reserveOccurrence(
  db: PoolClient,
  owner: string,
  series: SeriesRow,
  date: string,
  boundary: string,
) {
  const args = [owner, series.id, date];
  const { rowCount } = await db.query(
    `INSERT INTO app.recurrence_slots
       (user_id, series_id, scheduled_local_date, list_id, scheduled_due_boundary_utc, schedule_revision)
     VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (series_id, scheduled_local_date) DO NOTHING`,
    [...args, series.list_id, new Date(boundary), series.schedule_revision],
  );
  if (!rowCount) {
    const {
      rows: [existing],
    } = await db.query<{ boundary: Date }>(
      `SELECT scheduled_due_boundary_utc AS boundary FROM app.recurrence_slots
       WHERE user_id = $1 AND series_id = $2 AND scheduled_local_date = $3`,
      args,
    );
    return { boundary: existing.boundary, task: null };
  }
  const task = await insertOwnedTask(
    db,
    owner,
    series.list_id,
    {
      title: series.template_title,
      description: series.template_description,
      priority: series.template_priority,
      due_time: series.template_due_time,
      reminder_offsets_minutes: series.template_reminder_offsets,
    },
    calendar,
    null,
    {
      seriesId: series.id,
      date,
      timezone: series.timezone,
      boundary,
    },
  );
  await db.query(
    `WITH copies AS MATERIALIZED (
       SELECT t.*, gen_random_uuid() AS task_id FROM app.recurrence_template_subtasks t
       WHERE t.user_id = $1 AND t.series_id = $2
     )
     INSERT INTO app.tasks (id, user_id, list_id, parent_task_id, title, description, priority)
     SELECT child.task_id, child.user_id, child.list_id, COALESCE(parent.task_id, $3),
       child.title, child.description, child.priority
     FROM copies child LEFT JOIN copies parent ON parent.id = child.parent_template_id`,
    [owner, series.id, task.id],
  );
  await db.query(
    `UPDATE app.recurrence_slots SET task_id = $4
     WHERE user_id = $1 AND series_id = $2 AND scheduled_local_date = $3`,
    [...args, task.id],
  );
  return { boundary: new Date(boundary), task };
}

export async function saveCursor(
  db: PoolClient,
  owner: string,
  id: string,
  date: string,
  boundary: Date,
) {
  await db.query(
    `UPDATE app.recurrence_series
     SET last_generated_slot = $3, last_generated_due_boundary_utc = $4, next_evaluation_at_utc = $4
     WHERE user_id = $1 AND id = $2`,
    [owner, id, date, boundary],
  );
}

export const generateOccurrences: NonNullable<
  AutomationHandlers["generate"]
> = async (db, { ownerId, seriesId, revision, limit }) => {
  const stopAt = performance.now() + catchUpBatchMs;
  const series = await findSeries(db, ownerId, seriesId);
  let date = series.last_generated_slot;
  let boundary = series.last_generated_due_boundary_utc;
  if (!date || !boundary || series.schedule_revision !== revision)
    throw new Error("Recurrence cursor or revision invalid");
  const {
    rows: [{ now }],
  } = await db.query<{ now: Date }>("SELECT statement_timestamp() AS now");
  const nextDate = recurrenceCalendar(series.start_date, series.rule);
  let nextEvaluation: Date | null = boundary;
  for (let count = 0; count < limit && boundary <= now; count += 1) {
    // Finish one slot before yielding, so slow batches still advance the cursor.
    if (count > 0 && performance.now() >= stopAt) break;
    const next = nextDate(date);
    const nextBoundary = next && scheduledBoundary(series, next);
    if (!next || !nextBoundary) {
      nextEvaluation = null;
      break;
    }
    const slot = await reserveOccurrence(
      db,
      ownerId,
      series,
      next,
      nextBoundary,
    );
    date = next;
    boundary = slot.boundary;
    nextEvaluation = boundary;
  }
  if (date !== series.last_generated_slot)
    await saveCursor(db, ownerId, seriesId, date, boundary);
  return nextEvaluation;
};
