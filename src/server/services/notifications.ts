import "server-only";
import type { Pool, PoolClient } from "pg";
import type { z } from "zod";
import type {
  NotificationDetailsQuery,
  NotificationGroup,
  NotificationPreferences,
  NotificationSummary,
  notificationPreferencesPatchSchema,
} from "../../contracts/notifications.ts";
import { ApiError } from "../api/errors.ts";
import { createCursorCodec } from "../api/pagination.ts";
import { requireVersion } from "../api/preconditions.ts";
import {
  withAutomationOwnerTransaction,
  withReadSnapshot,
} from "../db/transaction.ts";
import { replanDigest } from "../notifications/digest-plan.ts";
import { readServerEnvironment } from "../env.ts";

const scope = { collection: "notifications" };
export const summaryPageSize = 25;

function readPreferences(db: Pool | PoolClient, owner: string) {
  return db
    .query<NotificationPreferences>(
      `SELECT p.version, p.daily_summary_enabled, p.daily_summary_push_enabled,
        to_char(p.daily_summary_local_time, 'HH24:MI') AS daily_summary_local_time, u.timezone
     FROM app.notification_preferences p JOIN app.users u ON u.id = p.user_id
     WHERE p.user_id = $1`,
      [owner],
    )
    .then(({ rows: [preferences] }) => {
      if (!preferences) throw new ApiError("NOT_FOUND");
      return preferences;
    });
}

type NotificationRow = {
  id: string;
  local_date: string;
  created_at: Date;
  cursor_time: string;
  read_at: Date | null;
};
type SummaryTask = NotificationSummary["today"]["tasks"][number];
type GroupRow = SummaryTask & {
  notification_id: string;
  group: NotificationGroup;
  total: number;
  rank: number;
};
const notificationColumns = `n.id, j.local_date::text, n.created_at, n.created_at::text AS cursor_time, n.read_at`;
const ownedDigests = `FROM app.in_app_notifications n JOIN app.notification_jobs j
    ON j.id = n.job_id AND j.user_id = n.user_id AND j.kind = 'digest'
  WHERE n.user_id = $1 AND n.kind = 'digest'`;

async function readSummaries(
  client: PoolClient,
  owner: string,
  records: NotificationRow[],
  query: NotificationDetailsQuery = {},
) {
  const items = new Map<string, NotificationSummary>(
    records.map((row) => [
      row.id,
      {
        id: row.id,
        kind: "digest",
        local_date: row.local_date,
        created_at: row.created_at.toISOString(),
        read_at: row.read_at?.toISOString() ?? null,
        today: { total: 0, tasks: [] },
        this_week: { total: 0, tasks: [] },
      },
    ]),
  );
  if (items.size === 0) return [];
  const offset = ((query.page ?? 1) - 1) * summaryPageSize;
  const { rows } = await client.query<GroupRow>(
    `WITH members AS (
       SELECT d.notification_id, t.id, t.title, t.priority, t.due_date, t.due_time, t.created_at,
         CASE WHEN t.due_date = j.local_date THEN 'today' ELSE 'this_week' END AS section
       FROM app.digest_tasks d JOIN app.tasks t ON t.id = d.task_id AND t.user_id = d.user_id
       JOIN app.in_app_notifications n ON n.id = d.notification_id AND n.user_id = d.user_id
       JOIN app.notification_jobs j ON j.id = n.job_id AND j.user_id = n.user_id
       WHERE d.user_id = $1 AND d.notification_id = ANY($2::uuid[]) AND t.status <> 'completed'
         AND t.due_date BETWEEN j.local_date AND j.local_date + (7 - extract(isodow FROM j.local_date)::int)
     ), ranked AS (
       SELECT *, count(*) OVER (PARTITION BY notification_id, section)::int AS total,
         row_number() OVER (PARTITION BY notification_id, section ORDER BY
           CASE priority WHEN 'urgent' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END DESC,
           due_time ASC NULLS LAST, created_at, id)::int AS rank
       FROM members
     )
     SELECT notification_id, section AS "group", total, rank, id, title, priority, due_date::text,
       to_char(due_time, 'HH24:MI') AS due_time
     FROM ranked
     WHERE rank = 1 OR (rank > CASE WHEN section = $3 THEN $4::int ELSE 0 END
       AND rank <= CASE WHEN section = $3 THEN $4::int + $5::int ELSE 5 END)
     ORDER BY notification_id, section, rank`,
    [owner, [...items.keys()], query.group ?? null, offset, summaryPageSize],
  );
  for (const { notification_id, group, total, rank, ...task } of rows) {
    const summary = items.get(notification_id)![group];
    summary.total = total;
    if (group !== query.group || rank > offset) summary.tasks.push(task);
  }
  return [...items.values()];
}

export function createNotificationService(
  db: Pool,
  authorize?: (client: PoolClient) => Promise<void>,
) {
  return {
    preferences: (owner: string) => readPreferences(db, owner),
    patchPreferences: (
      owner: string,
      patch: z.infer<typeof notificationPreferencesPatchSchema>,
      ifMatch: string | null,
    ) =>
      withAutomationOwnerTransaction(db, owner, async (client) => {
        await authorize?.(client);
        const current = await readPreferences(client, owner);
        requireVersion(ifMatch, current.version);
        const enabled =
          patch.daily_summary_enabled ?? current.daily_summary_enabled;
        const push =
          patch.daily_summary_push_enabled ??
          current.daily_summary_push_enabled;
        const time =
          patch.daily_summary_local_time ?? current.daily_summary_local_time;
        if (
          enabled === current.daily_summary_enabled &&
          push === current.daily_summary_push_enabled &&
          time === current.daily_summary_local_time
        )
          return current;
        await client.query(
          `UPDATE app.notification_preferences SET daily_summary_enabled = $2,
             daily_summary_push_enabled = $3, daily_summary_local_time = $4,
             schedule_revision = schedule_revision + 1 WHERE user_id = $1`,
          [owner, enabled, push, time],
        );
        await replanDigest(client, owner);
        return readPreferences(client, owner);
      }),
    list: (
      owner: string,
      { limit, cursor }: { limit: number; cursor?: string },
    ) =>
      withReadSnapshot(db, async (client) => {
        const codec = createCursorCodec(readServerEnvironment().CURSOR_SECRET);
        const [time, id] = cursor
          ? codec.decode(cursor, owner, scope)
          : [null, null];
        const { rows } = await client.query<NotificationRow>(
          `SELECT ${notificationColumns} ${ownedDigests}
           AND ($2::timestamptz IS NULL OR (n.created_at, n.id) < ($2::timestamptz, $3::uuid))
           ORDER BY n.created_at DESC, n.id DESC LIMIT $4`,
          [owner, time, id, limit + 1],
        );
        const kept = rows.slice(0, limit);
        const last = kept.at(-1);
        return {
          items: await readSummaries(client, owner, kept),
          next_cursor:
            rows.length > limit && last
              ? codec.encode(owner, scope, [last.cursor_time, last.id])
              : null,
        };
      }),
    get: (owner: string, id: string, query: NotificationDetailsQuery = {}) =>
      withReadSnapshot(db, async (client) => {
        const { rows } = await client.query<NotificationRow>(
          `SELECT ${notificationColumns} ${ownedDigests} AND n.id = $2`,
          [owner, id],
        );
        const [item] = await readSummaries(client, owner, rows, query);
        if (!item) throw new ApiError("NOT_FOUND");
        return item;
      }),
    markRead: (owner: string, id: string) =>
      withAutomationOwnerTransaction(db, owner, async (client) => {
        await authorize?.(client);
        const {
          rows: [notification],
        } = await client.query<{ read_at: Date }>(
          `UPDATE app.in_app_notifications SET read_at = COALESCE(read_at, statement_timestamp())
           WHERE user_id = $1 AND id = $2 AND kind = 'digest' RETURNING read_at`,
          [owner, id],
        );
        if (!notification) throw new ApiError("NOT_FOUND");
        return { read_at: notification.read_at.toISOString() };
      }),
  };
}
