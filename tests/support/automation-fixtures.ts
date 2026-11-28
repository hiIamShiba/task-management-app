import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { expect, vi } from "vitest";
import type { AutomationHandlers } from "../../src/server/automation/worker.ts";
import { seedOwners } from "./fixtures.ts";

export type OwnerFixture = Awaited<ReturnType<typeof seedOwners>>[number];

export async function waitForAdvisoryLockWaiter(pool: Pool) {
  await vi.waitFor(
    async () => {
      const {
        rows: [lock],
      } = await pool.query<{ waiting: boolean }>(
        `SELECT EXISTS (
           SELECT FROM pg_locks WHERE locktype = 'advisory' AND NOT granted
             AND database = (SELECT oid FROM pg_database WHERE datname = current_database())
         ) AS waiting`,
      );
      expect(lock.waiting).toBe(true);
    },
    {
      timeout: 2000,
      message: "Expected a waiting advisory lock in the test database",
    },
  );
}

export async function addSubscription(
  pool: Pool,
  owner: string,
  id = randomUUID(),
) {
  await pool.query(
    `INSERT INTO app.push_subscriptions (id,user_id,endpoint_hash,encrypted_subscription,encryption_key_version)
     VALUES ($1,$2,replace($1::uuid::text,'-','') || repeat('0',32),decode(repeat('ab',32),'hex'),1)`,
    [id, owner],
  );
  return id;
}

export async function addDueJob(
  pool: Pool,
  fixture: OwnerFixture,
  task: string = fixture.grandchild,
  offset = 15,
  historical = false,
) {
  const id = randomUUID();
  const reminder = randomUUID();
  await pool.query(
    `WITH minute AS (
       SELECT date_trunc('minute', statement_timestamp())
         + ($3::int * interval '1 minute')
         - CASE WHEN $4::boolean THEN interval '1 hour' ELSE interval '0' END AS due
     )
     UPDATE app.tasks SET due_date = (minute.due AT TIME ZONE 'UTC')::date,
       due_time = (minute.due AT TIME ZONE 'UTC')::time, due_timezone = 'UTC', due_at_utc = minute.due
     FROM minute WHERE id = $1 AND user_id = $2`,
    [task, fixture.owner, offset, historical],
  );
  await pool.query(
    `WITH reminder AS (
       INSERT INTO app.task_reminders (id,task_id,user_id,offset_minutes,fire_at_utc,schedule_revision)
       SELECT $1,id,user_id,$5,due_at_utc - ($5::int * interval '1 minute'),schedule_revision
       FROM app.tasks WHERE id = $2 AND user_id = $3 RETURNING *
     )
     INSERT INTO app.notification_jobs
       (id,user_id,list_id,task_id,reminder_id,kind,schedule_revision,scheduled_for_utc,next_attempt_at)
     SELECT $4,t.user_id,t.list_id,t.id,r.id,'due',r.schedule_revision,r.fire_at_utc,r.fire_at_utc
     FROM app.tasks t JOIN reminder r ON r.task_id = t.id AND r.user_id = t.user_id`,
    [reminder, task, fixture.owner, id, offset],
  );
  return { id, reminder };
}

export async function addSeriesJob(pool: Pool, fixture: OwnerFixture) {
  const id = randomUUID();
  const series = randomUUID();
  const template = randomUUID();
  await pool.query(
    `WITH series AS (
       INSERT INTO app.recurrence_series
         (id,user_id,list_id,template_title,timezone,frequency,interval_weeks,weekdays,start_date,anchor_week_start,next_evaluation_at_utc)
       VALUES ($1,$2,$3,'Recurring task','UTC','weekly',1,ARRAY[1],'2026-11-23','2026-11-23',statement_timestamp())
       RETURNING *
     )
     INSERT INTO app.notification_jobs
       (id,user_id,list_id,series_id,kind,schedule_revision,scheduled_for_utc,next_attempt_at)
     SELECT $4,user_id,list_id,id,'recurrence',schedule_revision,next_evaluation_at_utc,next_evaluation_at_utc FROM series`,
    [series, fixture.owner, fixture.list, id],
  );
  await pool.query(
    `INSERT INTO app.recurrence_template_subtasks (id,series_id,user_id,list_id,title,position)
     VALUES ($1,$2,$3,$4,'Template subtask',0)`,
    [template, series, fixture.owner, fixture.list],
  );
  return { id, series };
}

export async function createFixtureOccurrence(
  client: PoolClient,
  series: Parameters<NonNullable<AutomationHandlers["generate"]>>[1],
) {
  const task = randomUUID();
  const { rowCount } = await client.query(
    `INSERT INTO app.recurrence_slots
       (series_id,user_id,list_id,scheduled_local_date,scheduled_due_boundary_utc,schedule_revision)
     VALUES ($1,$2,$3,'2026-11-23','2026-11-24T00:00:00Z',$4)
     ON CONFLICT DO NOTHING`,
    [series.seriesId, series.ownerId, series.listId, series.revision],
  );
  if (rowCount === 0) return null;
  await client.query(
    `INSERT INTO app.tasks
       (id,user_id,list_id,series_id,title,scheduled_local_date,scheduled_due_boundary_utc,scheduled_timezone)
     VALUES ($1,$2,$3,$4,'Occurrence','2026-11-23','2026-11-24T00:00:00Z','UTC')`,
    [task, series.ownerId, series.listId, series.seriesId],
  );
  await client.query(
    `UPDATE app.recurrence_slots SET task_id = $2
     WHERE series_id = $1 AND scheduled_local_date = '2026-11-23'`,
    [series.seriesId, task],
  );
  return task;
}
