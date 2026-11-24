import "server-only";
import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { lockOwnedResources } from "../db/transaction.ts";

export type JobKind = "recurrence" | "due" | "digest";
export type Claim = { id: string; user_id: string; lease_token: string };
type Job = Claim & {
  kind: JobKind;
  list_id: string | null;
  series_id: string | null;
  task_id: string | null;
  schedule_revision: number;
  attempts: number;
  devices_selected: boolean;
};
export type EligibleJob = Job & {
  eligibility_ms: number;
  local_date: string | null;
  digest_expires_at: Date | null;
  digest_in_app: boolean;
  digest_push: boolean;
};
type Status = "pending" | "sent" | "failed" | "cancelled" | "unknown";

export async function claimAutomationJob(pool: Pool, kinds: JobKind[]) {
  if (!kinds.length) return;
  const {
    rows: [claim],
  } = await pool.query<Claim>(
    `WITH ready AS (
       SELECT j.id FROM app.notification_jobs AS j
       WHERE j.kind = ANY($1::text[]) AND j.scheduled_for_utc <= statement_timestamp()
         AND ((j.status = 'pending' AND j.next_attempt_at <= statement_timestamp())
           OR (j.status = 'processing' AND j.lease_until <= statement_timestamp()))
         AND NOT EXISTS (SELECT FROM app.notification_handoffs h WHERE h.user_id = j.user_id)
       ORDER BY j.next_attempt_at, j.id LIMIT 1 FOR UPDATE OF j SKIP LOCKED
     )
     UPDATE app.notification_jobs AS j
     SET status = 'processing', lease_token = $2, lease_until = clock_timestamp() + interval '60 seconds'
     FROM ready WHERE j.id = ready.id RETURNING j.id, j.user_id, j.lease_token`,
    [kinds, randomUUID()],
  );
  return claim;
}

export async function lockClaim(client: PoolClient, claim: Claim) {
  const {
    rows: [job],
  } = await client.query<Job>(
    `SELECT j.* FROM app.notification_jobs j
     WHERE j.id = $1 AND j.user_id = $2 AND j.lease_token = $3`,
    claimParameters(claim),
  );
  if (!job) return;
  await lockOwnedResources(client, claim.user_id, {
    lists: job.list_id ? [job.list_id] : [],
    series: job.series_id ? [job.series_id] : [],
    tasks: job.task_id ? [job.task_id] : [],
  });
  // A lease can expire and be reassigned while this worker waits for the owner.
  const {
    rows: [locked],
  } = await client.query<Job>(
    `SELECT j.* FROM app.notification_jobs j
     WHERE j.id = $1 AND j.user_id = $2 AND j.lease_token = $3
       AND j.lease_until > clock_timestamp() FOR UPDATE`,
    claimParameters(claim),
  );
  return locked;
}

export async function readEligibility(client: PoolClient, job: Job) {
  const {
    rows: [result],
  } = await client.query<EligibleJob>(
    `SELECT j.*, j.local_date::text,
       p.daily_summary_enabled AS digest_in_app, p.daily_summary_push_enabled AS digest_push,
       (1000 * extract(epoch FROM (
         LEAST(j.lease_until, t.due_at_utc + CASE r.offset_minutes WHEN 0 THEN interval '5 seconds' ELSE interval '0' END,
           COALESCE(j.digest_expires_at, (j.local_date + 1)::timestamp AT TIME ZONE u.timezone))
           - statement_timestamp()
       )))::float8 AS eligibility_ms
     FROM app.notification_jobs j JOIN app.users u ON u.id = j.user_id
     JOIN app.notification_preferences p ON p.user_id = j.user_id
     LEFT JOIN app.tasks t ON t.id = j.task_id AND t.user_id = j.user_id
     LEFT JOIN app.task_reminders r ON r.id = j.reminder_id AND r.user_id = j.user_id
     LEFT JOIN app.recurrence_series s ON s.id = j.series_id AND s.user_id = j.user_id
     WHERE j.id = $1 AND j.user_id = $2 AND j.lease_token = $3
       AND j.lease_until > statement_timestamp() AND j.scheduled_for_utc <= statement_timestamp()
       AND CASE j.kind
         WHEN 'due' THEN t.status <> 'completed' AND t.schedule_revision = j.schedule_revision
           AND r.cancelled_at IS NULL AND r.fire_at_utc = j.scheduled_for_utc
           AND r.fire_at_utc = t.due_at_utc - r.offset_minutes * interval '1 minute'
           AND t.due_at_utc + CASE r.offset_minutes WHEN 0 THEN interval '5 seconds' ELSE interval '0' END > statement_timestamp()
         WHEN 'digest' THEN p.schedule_revision = j.schedule_revision
           AND (p.daily_summary_enabled OR p.daily_summary_push_enabled)
           AND (j.digest_expires_at IS NULL OR j.digest_expires_at > statement_timestamp())
           AND j.local_date = (statement_timestamp() AT TIME ZONE u.timezone)::date
         WHEN 'recurrence' THEN s.cancelled_at IS NULL AND s.schedule_revision = j.schedule_revision
           AND s.next_evaluation_at_utc <= statement_timestamp()
       END`,
    claimParameters(job),
  );
  return result;
}

export function claimParameters(claim: Claim): [string, string, string] {
  return [claim.id, claim.user_id, claim.lease_token];
}

export async function finishClaim(
  client: Pool | PoolClient,
  claim: Claim,
  status: Status,
  nextAttempt: Date | null = null,
  attempts: number | null = null,
) {
  await client.query(
    `UPDATE app.notification_jobs
     SET status = $4, lease_token = NULL, lease_until = NULL,
         next_attempt_at = COALESCE($5, next_attempt_at), attempts = COALESCE($6, attempts),
         scheduled_for_utc = CASE WHEN kind = 'recurrence' THEN COALESCE($5, scheduled_for_utc) ELSE scheduled_for_utc END
     WHERE id = $1 AND user_id = $2 AND lease_token = $3
       AND NOT EXISTS (SELECT FROM app.notification_handoffs h WHERE h.job_id = $1)`,
    [...claimParameters(claim), status, nextAttempt, attempts],
  );
}

export async function deferClaim(
  client: Pool | PoolClient,
  claim: Claim,
  seconds: number,
  attempts: number | null = null,
) {
  await client.query(
    `UPDATE app.notification_jobs SET status = 'pending', lease_token = NULL, lease_until = NULL,
       next_attempt_at = statement_timestamp() + $4::int * interval '1 second',
       attempts = COALESCE($5, attempts)
     WHERE id = $1 AND user_id = $2 AND lease_token = $3
       AND NOT EXISTS (SELECT FROM app.notification_handoffs h WHERE h.job_id = $1)`,
    [...claimParameters(claim), seconds, attempts],
  );
}

export async function deferContendedClaim(pool: Pool, claim: Claim) {
  // Leave locked claims to the active worker or normal lease recovery.
  await pool.query(
    `WITH available_claim AS (
       SELECT j.id FROM app.notification_jobs AS j
       WHERE j.id = $1 AND j.user_id = $2 AND j.lease_token = $3
       FOR UPDATE OF j SKIP LOCKED
     )
     UPDATE app.notification_jobs AS j
     SET status = 'pending', lease_token = NULL, lease_until = NULL,
         next_attempt_at = statement_timestamp() + interval '1 second'
     FROM available_claim
     WHERE j.id = available_claim.id
       AND NOT EXISTS (SELECT FROM app.notification_handoffs h WHERE h.job_id = j.id)`,
    claimParameters(claim),
  );
}

const retryDelays = [30, 120, 600, 1800, 7200];
export function retryDelay(attempt: number) {
  const seconds = retryDelays[attempt - 1];
  return seconds === undefined
    ? null
    : Math.round(seconds * (0.9 + Math.random() * 0.2));
}
