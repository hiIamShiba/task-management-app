import "server-only";
import { createHash } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { idSchema } from "../../contracts/resources.ts";
import { ApiError } from "../api/errors.ts";

// Keep this mapping stable for the future session-lock dispatch boundary in M11.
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

// Call only inside withOwnerTransaction. Extend the fixed order with series/jobs in M11.
export async function lockOwnedResources(
  client: PoolClient,
  ownerId: string,
  resources: { lists?: string[]; tasks?: string[] },
): Promise<void> {
  for (const [table, ids] of [
    ["task_lists", resources.lists],
    ["tasks", resources.tasks],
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
