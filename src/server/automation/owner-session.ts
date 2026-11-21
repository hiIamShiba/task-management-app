import "server-only";
import type { Pool, PoolClient } from "pg";
import { ownerLockKey } from "../db/transaction.ts";

export async function withDispatchOwner(
  pool: Pool,
  ownerId: string,
  action: (client: PoolClient, connection: AbortSignal) => Promise<void>,
) {
  const key = ownerLockKey(ownerId);
  const client = await pool.connect();
  const connection = new AbortController();
  const lost = () => connection.abort();
  client.on("error", lost);
  client.on("end", lost);
  let discard = true;
  try {
    const {
      rows: [lock],
    } = await client.query<{ held: boolean }>(
      "SELECT pg_try_advisory_lock($1::bigint) AS held",
      [key],
    );
    if (!lock.held) {
      discard = false;
      return false;
    }
    let completed = false;
    try {
      await action(client, connection.signal);
      completed = true;
    } finally {
      if (!connection.signal.aborted) {
        const {
          rows: [unlock],
        } = await client.query<{ released: boolean }>(
          "SELECT pg_advisory_unlock($1::bigint) AS released",
          [key],
        );
        if (!unlock.released) throw new Error("Unconfirmed dispatch unlock");
        discard = !completed;
      }
    }
    connection.signal.throwIfAborted();
    return true;
  } finally {
    client.release(discard || connection.signal.aborted);
    client.off("error", lost);
    client.off("end", lost);
  }
}

export async function inDispatchTransaction<T>(
  client: PoolClient,
  action: () => Promise<T>,
) {
  await client.query("BEGIN");
  try {
    const result = await action();
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  }
}
