import "server-only";
import { createHash } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { idSchema } from "../../contracts/resources.ts";
import { ApiError } from "../api/errors.ts";

export function ownerLockKey(ownerId: string): string {
  const canonical = idSchema.parse(ownerId).toLowerCase();
  return createHash("sha256")
    .update(`task-app:owner:${canonical}`)
    .digest()
    .readBigInt64BE()
    .toString();
}

export async function withOwnerTransaction<T>(
  pool: Pool,
  ownerId: string,
  action: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const key = ownerLockKey(ownerId);
  return withTransaction(pool, async (client) => {
    // Lock order: owner -> lists -> series -> tasks -> jobs. Sort sibling UUIDs.
    await client.query("SELECT pg_advisory_xact_lock($1::bigint)", [key]);
    return action(client);
  });
}

export async function withAutomationOwnerTransaction<T>(
  pool: Pool,
  ownerId: string,
  action: (client: PoolClient) => Promise<T>,
): Promise<T> {
  try {
    return await withOwnerTransaction(pool, ownerId, async (client) => {
      if (await hasOwnerHandoff(client, ownerId))
        throw new ApiError("AUTOMATION_BUSY", {}, 2);
      return action(client);
    });
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "55P03")
      throw new ApiError("AUTOMATION_BUSY", {}, 2);
    throw error;
  }
}

export async function hasOwnerHandoff(client: PoolClient, ownerId: string) {
  const result = await client.query(
    "SELECT 1 FROM app.notification_handoffs WHERE user_id = $1",
    [ownerId],
  );
  return result.rowCount !== 0;
}

export async function withTransaction<T>(
  pool: Pool,
  action: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  let discard = false;
  try {
    await client.query("BEGIN");
    const result = await action(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      discard = true;
    }
    throw error;
  } finally {
    client.release(discard);
  }
}

export function withReadSnapshot<T>(
  pool: Pool,
  action: (client: PoolClient) => Promise<T>,
): Promise<T> {
  return withTransaction(pool, async (client) => {
    await client.query(
      "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY",
    );
    return action(client);
  });
}

// Call inside a transaction holding the owner advisory lock.
export async function lockOwnedResources(
  client: PoolClient,
  ownerId: string,
  resources: {
    lists?: string[];
    series?: string[];
    tasks?: string[];
    jobs?: string[];
  },
): Promise<void> {
  for (const [table, ids] of [
    ["task_lists", resources.lists],
    ["recurrence_series", resources.series],
    ["tasks", resources.tasks],
    ["notification_jobs", resources.jobs],
  ] as const) {
    const uniqueIds = [
      ...new Set((ids ?? []).map((id) => idSchema.parse(id).toLowerCase())),
    ].sort();
    if (!uniqueIds.length) continue;
    const result = await client.query(
      `SELECT id FROM app.${table} WHERE user_id=$1 AND id=ANY($2::uuid[]) ORDER BY id FOR UPDATE`,
      [ownerId, uniqueIds],
    );
    if (result.rowCount !== uniqueIds.length) throw new ApiError("NOT_FOUND");
  }
}
