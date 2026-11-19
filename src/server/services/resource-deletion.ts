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

// Task jobs arrive in later milestones. Both lifecycle changes use this transaction hook.
export const cancelResourceWork: CancelResourceWork = async () => {};

export async function auditResource(
  client: PoolClient,
  ownerId: string,
  resource: Resource,
  event: "TASK_TITLE_CHANGED" | "TASK_DELETED" | "LIST_DELETED",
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
