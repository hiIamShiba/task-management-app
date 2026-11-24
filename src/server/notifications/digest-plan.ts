import "server-only";
import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import {
  inDispatchTransaction,
  withDispatchOwner,
} from "../automation/owner-session.ts";
import { hasOwnerHandoff } from "../db/transaction.ts";
import { digestCalendar } from "./digest-calendar.ts";

// The caller holds the owner advisory lock and has checked the handoff fence.
export async function replanDigest(
  client: PoolClient,
  owner: string,
  changed = true,
) {
  const {
    rows: [preference],
  } = await client.query<{
    timezone: string;
    time: string;
    revision: number;
    enabled: boolean;
    now: Date;
  }>(
    `SELECT u.timezone, to_char(p.daily_summary_local_time, 'HH24:MI') AS time,
       p.schedule_revision AS revision,
       p.daily_summary_enabled OR p.daily_summary_push_enabled AS enabled,
       statement_timestamp() AS now
     FROM app.notification_preferences p JOIN app.users u ON u.id = p.user_id
     JOIN app.digest_plans d ON d.user_id = p.user_id
     WHERE p.user_id = $1 AND ($2 OR d.next_plan_at <= statement_timestamp())`,
    [owner, changed],
  );
  if (!preference) return;
  const { date, scheduledAt, expiresAt } = digestCalendar(
    preference.now,
    preference.time,
    preference.timezone,
  );

  await client.query(
    `WITH cancelled AS (
       UPDATE app.notification_jobs SET status = 'cancelled', lease_token = NULL, lease_until = NULL
       WHERE user_id = $1 AND kind = 'digest' AND status IN ('pending', 'processing')
         AND (local_date <> $2::date OR NOT $3)
       RETURNING id, local_date
     )
     UPDATE app.notification_deliveries d SET state = 'cancelled'
     FROM cancelled c WHERE d.job_id = c.id AND c.local_date <> $2::date AND d.state = 'pending'`,
    [owner, date, preference.enabled],
  );
  if (preference.enabled && Date.parse(scheduledAt) < Date.parse(expiresAt)) {
    await client.query(
      `INSERT INTO app.notification_jobs AS j
         (id, user_id, kind, local_date, schedule_revision, scheduled_for_utc, next_attempt_at, digest_expires_at)
       VALUES ($1, $2, 'digest', $3, $4, $5, $5, $6)
       ON CONFLICT (user_id, local_date) WHERE kind = 'digest' DO UPDATE SET
         schedule_revision = excluded.schedule_revision, scheduled_for_utc = excluded.scheduled_for_utc,
         next_attempt_at = excluded.next_attempt_at, digest_expires_at = excluded.digest_expires_at,
         status = 'pending', lease_token = NULL, lease_until = NULL
       WHERE j.status IN ('pending', 'processing', 'cancelled')
         AND (j.schedule_revision <> excluded.schedule_revision OR j.status = 'cancelled')`,
      [randomUUID(), owner, date, preference.revision, scheduledAt, expiresAt],
    );
  }
  await client.query(
    "UPDATE app.digest_plans SET next_plan_at = $2 WHERE user_id = $1",
    [owner, preference.enabled ? expiresAt : "infinity"],
  );
}

export async function planDueDigests(pool: Pool, stopping: AbortSignal) {
  const { rows } = await pool.query<{ user_id: string }>(
    `SELECT d.user_id FROM app.digest_plans d
     WHERE d.next_plan_at <= statement_timestamp()
       AND NOT EXISTS (SELECT FROM app.notification_handoffs h WHERE h.user_id = d.user_id)
     ORDER BY d.next_plan_at, d.user_id LIMIT 25`,
  );
  let planned = 0;
  for (const row of rows) {
    if (stopping.aborted) break;
    await withDispatchOwner(pool, row.user_id, (client) =>
      inDispatchTransaction(client, async () => {
        if (await hasOwnerHandoff(client, row.user_id)) return;
        await replanDigest(client, row.user_id, false);
        planned++;
      }),
    );
  }
  return planned;
}
