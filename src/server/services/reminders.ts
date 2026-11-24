import "server-only";
import type { PoolClient } from "pg";
import type { ReminderOffset } from "../../contracts/resources.ts";
import { ApiError } from "../api/errors.ts";

export function resolveReminderOffsets(
  requested: ReminderOffset[] | undefined,
  dueTime: string | null,
  previous: ReminderOffset[] = [],
) {
  if (!dueTime && requested?.length)
    throw new ApiError("VALIDATION_ERROR", {
      reminder_offsets_minutes: {
        message_key: "error.invalidField",
        params: {},
      },
    });
  return dueTime ? [...(requested ?? previous)].sort((a, b) => a - b) : [];
}

export async function planTaskReminders(
  db: PoolClient,
  owner: string,
  id: string,
) {
  await db.query(
    `WITH eligible AS (
       SELECT t.id, t.user_id, t.list_id, t.schedule_revision, o.minutes,
         t.due_at_utc - o.minutes * interval '1 minute' AS fire
       FROM app.tasks t CROSS JOIN LATERAL unnest(t.reminder_offsets_minutes) o(minutes)
       WHERE t.user_id = $1 AND t.id = $2 AND t.status <> 'completed'
     ), reminders AS (
       INSERT INTO app.task_reminders (id, task_id, user_id, offset_minutes, fire_at_utc, schedule_revision)
       SELECT gen_random_uuid(), id, user_id, minutes, fire, schedule_revision FROM eligible
       WHERE fire >= statement_timestamp()
       ON CONFLICT (task_id,offset_minutes,schedule_revision) DO NOTHING
       RETURNING id, task_id, user_id, offset_minutes, fire_at_utc, schedule_revision
     )
     INSERT INTO app.notification_jobs
       (id, user_id, list_id, task_id, reminder_id, kind, schedule_revision, scheduled_for_utc, next_attempt_at)
     SELECT gen_random_uuid(), r.user_id, e.list_id, r.task_id, r.id, 'due',
       r.schedule_revision, r.fire_at_utc, r.fire_at_utc
     FROM reminders r JOIN eligible e ON e.minutes = r.offset_minutes`,
    [owner, id],
  );
}

export async function replaceTaskReminders(
  db: PoolClient,
  owner: string,
  id: string,
) {
  await db.query(
    `WITH old_reminders AS (
       UPDATE app.task_reminders SET cancelled_at = statement_timestamp()
       WHERE user_id = $1 AND task_id = $2 AND cancelled_at IS NULL RETURNING id
     ), old_jobs AS (
       UPDATE app.notification_jobs SET status = 'cancelled', lease_token = NULL, lease_until = NULL
       WHERE user_id = $1 AND reminder_id IN (SELECT id FROM old_reminders)
         AND status IN ('pending', 'processing') RETURNING id
     )
     UPDATE app.notification_deliveries SET state = 'cancelled'
     WHERE user_id = $1 AND job_id IN (SELECT id FROM old_jobs) AND state = 'pending'`,
    [owner, id],
  );
  await planTaskReminders(db, owner, id);
}
