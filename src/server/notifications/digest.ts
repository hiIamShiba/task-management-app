import "server-only";
import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { catalogs } from "../../messages/catalog.ts";
import { formatMessage } from "../../messages/format.ts";
import type { Locale } from "../../messages/locale.ts";
import type { EligibleJob } from "../automation/queue.ts";
import type { PushContent } from "../ports.ts";
import { digestSunday } from "./digest-calendar.ts";

export async function writeDigest(client: PoolClient, job: EligibleJob) {
  const date = job.local_date;
  if (!date) throw new Error("Missing Daily Summary date");
  await client.query(
    `WITH notification AS (
       INSERT INTO app.in_app_notifications (id, user_id, job_id, kind, message_key)
       SELECT $1, $2, $3, 'digest', 'summary.title'
       WHERE $6::timestamptz > statement_timestamp()
       ON CONFLICT (job_id) DO NOTHING RETURNING id
     )
     INSERT INTO app.digest_tasks (notification_id, user_id, task_id)
     SELECT n.id, t.user_id, t.id FROM notification n CROSS JOIN app.tasks t
     WHERE t.user_id = $2 AND t.status <> 'completed' AND t.due_date BETWEEN $4::date AND $5::date`,
    [
      randomUUID(),
      job.user_id,
      job.id,
      date,
      digestSunday(date),
      job.digest_expires_at,
    ],
  );
}

export async function prepareDigestPush(
  client: PoolClient,
  job: EligibleJob,
): Promise<PushContent> {
  const date = job.local_date;
  if (!date || !job.digest_expires_at)
    throw new Error("Missing Daily Summary window");
  const {
    rows: [summary],
  } = await client.query<{ locale: Locale; today: number; this_week: number }>(
    `SELECT u.locale,
       count(t.id) FILTER (WHERE t.due_date = $2::date)::int AS today,
       count(t.id) FILTER (WHERE t.due_date > $2::date)::int AS this_week
     FROM app.users u LEFT JOIN app.tasks t ON t.user_id = u.id
       AND t.status <> 'completed' AND t.due_date BETWEEN $2::date AND $3::date
     WHERE u.id = $1 GROUP BY u.locale`,
    [job.user_id, date, digestSunday(date)],
  );
  const messages = catalogs[summary.locale];
  const counts = { todayCount: summary.today, weekCount: summary.this_week };
  return {
    messageKey: "push.digestBody",
    parameters: {
      todayCount: String(counts.todayCount),
      weekCount: String(counts.weekCount),
    },
    notification: {
      title: messages["push.digestTitle"],
      body: formatMessage(messages, summary.locale, "push.digestBody", counts),
      path: job.digest_in_app ? "/app/notifications" : "/app/today",
      expiresAt: job.digest_expires_at.toISOString(),
    },
  };
}
