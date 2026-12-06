import "server-only";
import { isIP } from "node:net";
import type { Pool } from "pg";
import { ApiError } from "../api/errors.ts";
import { withTransaction } from "../db/transaction.ts";
import type { AuthConfig } from "./config.ts";
import { keyedToken, tokenHash } from "./tokens.ts";

type Attempt = { hash: string; window: Date };

export async function reserveAttempt(
  db: Pool,
  config: AuthConfig,
  headers: Headers,
  ...[action, email]:
    | [action: "login" | "register" | "password-reset", email: string]
    | [action: "password-reset-confirm"]
): Promise<Attempt[]> {
  const clientIp = config.ipHeader ? headers.get(config.ipHeader) : "127.0.0.1";
  const family = clientIp ? isIP(clientIp) : 0;
  // A configured proxy must replace this header with a single canonical peer IP.
  if (!clientIp || !family || clientIp.includes("%"))
    throw new ApiError("FORBIDDEN");
  const ip =
    family === 6 ? new URL(`http://[${clientIp}]/`).hostname : clientIp;
  const duration = action === "login" ? 900 : 3600;
  const scopedHash = (scope: string, value: string) =>
    tokenHash(keyedToken(config.secret, `limit:${action}:${scope}`, value));
  const buckets = [
    { hash: scopedHash("ip", ip), limit: action === "login" ? 30 : 20 },
  ];
  if (email !== undefined)
    buckets.push({
      hash: scopedHash("account", email),
      limit: action === "login" ? 10 : 5,
    });
  buckets.sort((a, b) => a.hash.localeCompare(b.hash));

  return withTransaction(db, async (client) => {
    await client.query(`DELETE FROM app.auth_rate_limit_buckets WHERE ctid IN (
      SELECT ctid FROM app.auth_rate_limit_buckets WHERE expires_at <= statement_timestamp()
      ORDER BY expires_at LIMIT 32 FOR UPDATE SKIP LOCKED)`);
    const {
      rows: [{ window, retry_after }],
    } = await client.query<{ window: Date; retry_after: number }>(
      `
      WITH period AS (SELECT date_bin($1::int * interval '1 second', clock_timestamp(), 'epoch') AS start)
      SELECT start AS "window", GREATEST(1, ceil(extract(epoch FROM start + $1::int * interval '1 second' - clock_timestamp())))::int AS retry_after FROM period`,
      [duration],
    );
    for (const { hash, limit } of buckets) {
      const result = await client.query(
        `INSERT INTO app.auth_rate_limit_buckets (bucket_hash, window_start, expires_at)
        VALUES ($1, $2, $2::timestamptz + $3::int * interval '1 second')
        ON CONFLICT (bucket_hash, window_start) DO UPDATE
        SET attempt_count = app.auth_rate_limit_buckets.attempt_count + 1
        WHERE app.auth_rate_limit_buckets.attempt_count < $4`,
        [hash, window, duration, limit],
      );
      if (result.rowCount !== 1)
        throw new ApiError("RATE_LIMITED", {}, retry_after);
    }
    return buckets.map(({ hash }) => ({ hash, window }));
  });
}

export async function refundAttempt(
  db: Pool,
  attempts: Attempt[],
): Promise<void> {
  await withTransaction(db, async (client) => {
    // Reservations and refunds acquire bucket locks in the same order.
    for (const { hash, window } of attempts) {
      const key = [hash, window];
      const {
        rows: [bucket],
      } = await client.query<{ attempt_count: number }>(
        "SELECT attempt_count FROM app.auth_rate_limit_buckets WHERE bucket_hash = $1 AND window_start = $2 FOR UPDATE",
        key,
      );
      if (!bucket) continue;
      if (bucket.attempt_count === 1) {
        await client.query(
          "DELETE FROM app.auth_rate_limit_buckets WHERE bucket_hash = $1 AND window_start = $2",
          key,
        );
      } else {
        await client.query(
          "UPDATE app.auth_rate_limit_buckets SET attempt_count = attempt_count - 1 WHERE bucket_hash = $1 AND window_start = $2",
          key,
        );
      }
    }
  });
}
