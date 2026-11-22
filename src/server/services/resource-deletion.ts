import "server-only";
import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";

type Resource = { kind: "list" | "task"; id: string };
export type CancelResourceWork = (
  client: PoolClient,
  ownerId: string,
  resource: Resource,
  reason: "complete" | "delete",
) => Promise<void>;

export const cancelResourceWork: CancelResourceWork = async (
  client,
  ownerId,
  resource,
  reason,
) => {
  const scope = [ownerId, resource.id];
  if (resource.kind === "list") {
    await client.query(
      `SELECT id FROM app.recurrence_series WHERE user_id = $1 AND list_id = $2 ORDER BY id FOR UPDATE`,
      scope,
    );
    await client.query(
      `UPDATE app.recurrence_series SET cancelled_at = statement_timestamp(), next_evaluation_at_utc = NULL
       WHERE user_id = $1 AND list_id = $2 AND cancelled_at IS NULL`,
      scope,
    );
    await client.query(
      `SELECT id FROM app.tasks WHERE user_id = $1 AND list_id = $2 ORDER BY id FOR UPDATE`,
      scope,
    );
  }
  const column = resource.kind === "list" ? "list_id" : "task_id";
  await client.query(
    `WITH target AS (
       SELECT id FROM app.notification_jobs
       WHERE user_id = $1 AND ${column} = $2 AND status IN ('pending','processing')
       ORDER BY id FOR UPDATE
     )
     UPDATE app.notification_jobs AS j
     SET status = 'cancelled', lease_token = NULL, lease_until = NULL
     FROM target WHERE j.id = target.id`,
    scope,
  );
  if (reason === "complete") {
    await client.query(
      `UPDATE app.task_reminders SET cancelled_at = statement_timestamp()
       WHERE user_id = $1 AND task_id = $2 AND cancelled_at IS NULL`,
      scope,
    );
    await client.query(
      `UPDATE app.notification_deliveries AS d SET state = 'cancelled'
       FROM app.notification_jobs AS j
       WHERE d.job_id = j.id AND j.user_id = $1 AND j.task_id = $2 AND d.state = 'pending'`,
      scope,
    );
  }
};

export async function auditResource(
  client: PoolClient,
  ownerId: string,
  resource: Resource | { kind: "series"; id: string },
  event:
    "TASK_TITLE_CHANGED" | "TASK_DELETED" | "LIST_DELETED" | "SERIES_DELETED",
  requestId: string,
) {
  await client.query(
    `INSERT INTO app.audit_events
      (id, request_id, actor_user_id, event_code, resource_type, resource_id, outcome)
      VALUES ($1, $2, $3, $4, $5, $6, 'success')`,
    [randomUUID(), requestId, ownerId, event, resource.kind, resource.id],
  );
}

// The caller holds the owner/resource locks and has verified the confirmed ETag.
export async function deleteResource(
  client: PoolClient,
  ownerId: string,
  resource: Resource,
  requestId: string,
  cancel: CancelResourceWork,
) {
  await cancel(client, ownerId, resource, "delete");
  const table = resource.kind === "list" ? "task_lists" : "tasks";
  // Composite foreign keys cascade into the matching owner's content.
  await client.query(
    `DELETE FROM app.${table} WHERE user_id = $1 AND id = $2`,
    [ownerId, resource.id],
  );
  await auditResource(
    client,
    ownerId,
    resource,
    resource.kind === "list" ? "LIST_DELETED" : "TASK_DELETED",
    requestId,
  );
}
