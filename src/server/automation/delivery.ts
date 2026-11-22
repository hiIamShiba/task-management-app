import "server-only";
import type { Pool, PoolClient } from "pg";
import { withOwnerTransaction } from "../db/transaction.ts";
import type { Push, PushMessage, PushOutcome } from "../ports.ts";
import {
  claimParameters,
  finishClaim,
  retryDelay,
  type Claim,
} from "./queue.ts";

type Device = {
  subscription_id: string;
  encrypted_subscription: Buffer;
  encryption_key_version: number;
};

export async function selectDevice(
  client: PoolClient,
  claim: Claim,
  selectSubscriptions: boolean,
) {
  if (selectSubscriptions) {
    await client.query(
      `INSERT INTO app.notification_deliveries (job_id,subscription_id,user_id)
       SELECT $1,s.id,s.user_id FROM app.push_subscriptions s
       WHERE s.user_id = $2 AND s.revoked_at IS NULL
       ON CONFLICT (job_id,subscription_id) DO NOTHING`,
      [claim.id, claim.user_id],
    );
    await client.query(
      "UPDATE app.notification_jobs SET devices_selected = true WHERE id = $1 AND user_id = $2 AND lease_token = $3",
      claimParameters(claim),
    );
  }
  await client.query(
    `UPDATE app.notification_deliveries d SET state = 'cancelled'
     FROM app.push_subscriptions s WHERE d.job_id = $1 AND d.user_id = $2
     AND s.id = d.subscription_id AND s.user_id = d.user_id
     AND s.revoked_at IS NOT NULL AND d.state = 'pending'`,
    [claim.id, claim.user_id],
  );
  const {
    rows: [device],
  } = await client.query<Device>(
    `SELECT d.subscription_id,s.encrypted_subscription,s.encryption_key_version
     FROM app.notification_deliveries d JOIN app.push_subscriptions s
       ON s.id = d.subscription_id AND s.user_id = d.user_id
     WHERE d.job_id = $1 AND d.user_id = $2 AND d.state = 'pending'
       AND d.next_attempt_at <= statement_timestamp()
     ORDER BY d.next_attempt_at,d.subscription_id LIMIT 1 FOR UPDATE OF d`,
    [claim.id, claim.user_id],
  );
  return device;
}

export async function summarizeDelivery(client: PoolClient, claim: Claim) {
  const {
    rows: [summary],
  } = await client.query<{
    next: Date | null;
    accepted: boolean;
    unknown: boolean;
    failed: boolean;
  }>(
    `SELECT min(next_attempt_at) FILTER (WHERE state = 'pending') AS next,
       COALESCE(bool_or(state = 'accepted'),false) AS accepted,
       COALESCE(bool_or(state = 'unknown'),false) AS unknown,
       COALESCE(bool_or(state = 'failed'),false) AS failed
     FROM app.notification_deliveries WHERE job_id = $1 AND user_id = $2`,
    [claim.id, claim.user_id],
  );
  if (summary.next) {
    await finishClaim(client, claim, "pending", summary.next);
  } else {
    const status = summary.unknown
      ? "unknown"
      : summary.accepted
        ? "sent"
        : summary.failed
          ? "failed"
          : "sent";
    await finishClaim(client, claim, status);
  }
}

export async function cancelDeliveries(client: PoolClient, claim: Claim) {
  await client.query(
    `UPDATE app.notification_deliveries SET state = 'cancelled'
     WHERE job_id = $1 AND user_id = $2 AND state = 'pending'`,
    [claim.id, claim.user_id],
  );
}

export async function beginHandoff(
  client: PoolClient,
  claim: Claim,
  workerId: string,
  subscriptionId: string,
) {
  // Refresh the lease under the job row lock before publishing the fence.
  const renewed = await client.query(
    `UPDATE app.notification_jobs SET lease_until = clock_timestamp() + interval '60 seconds'
     WHERE id = $1 AND user_id = $2 AND lease_token = $3 AND lease_until > clock_timestamp()`,
    claimParameters(claim),
  );
  if (renewed.rowCount !== 1) return false;
  await client.query(
    `INSERT INTO app.notification_handoffs (job_id,user_id,lease_token,worker_id,subscription_id)
     VALUES ($1,$2,$3,$4,$5)`,
    [...claimParameters(claim), workerId, subscriptionId],
  );
  await client.query(
    `UPDATE app.notification_deliveries SET attempts = attempts + 1
     WHERE job_id = $1 AND user_id = $2 AND subscription_id = $3`,
    [claim.id, claim.user_id, subscriptionId],
  );
  return true;
}

export async function sendPush(
  push: Push,
  message: PushMessage,
  connection: AbortSignal,
  startBy: number,
): Promise<PushOutcome | "cancelled"> {
  connection.throwIfAborted();
  if (performance.now() >= startBy) return "cancelled";
  const signal = AbortSignal.any([connection, AbortSignal.timeout(10_000)]);
  let abort!: () => void;
  const timeout = new Promise<"unknown">((resolve) => {
    abort = () => resolve("unknown");
    signal.addEventListener("abort", abort, { once: true });
  });
  try {
    return await Promise.race([push.send(message, signal), timeout]);
  } catch {
    return "unknown";
  } finally {
    signal.removeEventListener("abort", abort);
  }
}

export async function recordHandoff(
  client: PoolClient,
  claim: Claim,
  workerId: string,
  outcome: PushOutcome | "cancelled",
) {
  const {
    rows: [handoff],
  } = await client.query<{
    subscription_id: string;
    attempts: number;
  }>(
    `SELECT h.subscription_id,d.attempts
     FROM app.notification_handoffs h
     JOIN app.notification_jobs j ON j.id = h.job_id AND j.user_id = h.user_id AND j.lease_token = h.lease_token
     JOIN app.notification_deliveries d ON d.job_id = h.job_id AND d.subscription_id = h.subscription_id
     WHERE h.job_id = $1 AND h.user_id = $2 AND h.lease_token = $3 AND h.worker_id = $4
     FOR UPDATE OF j`,
    [...claimParameters(claim), workerId],
  );
  if (!handoff) return false;
  const delay = outcome === "retryable" ? retryDelay(handoff.attempts) : null;
  const state =
    delay !== null
      ? "pending"
      : outcome === "retryable" ||
          outcome === "rejected" ||
          outcome === "revoked"
        ? "failed"
        : outcome;
  const device = [claim.id, claim.user_id, handoff.subscription_id];
  await client.query(
    `UPDATE app.notification_deliveries SET state = $4,
       next_attempt_at = COALESCE(statement_timestamp() + $5::int * interval '1 second',next_attempt_at),
       accepted_at = CASE WHEN $4 = 'accepted' THEN statement_timestamp() END
     WHERE job_id = $1 AND user_id = $2 AND subscription_id = $3`,
    [...device, state, delay],
  );
  if (outcome === "revoked" || outcome === "accepted") {
    await client.query(
      `UPDATE app.push_subscriptions SET
         revoked_at = CASE WHEN $3 = 'revoked' THEN statement_timestamp() ELSE revoked_at END,
         encrypted_subscription = CASE WHEN $3 = 'revoked' THEN NULL ELSE encrypted_subscription END,
         last_used_at = CASE WHEN $3 = 'accepted' THEN statement_timestamp() ELSE last_used_at END
       WHERE id = $1 AND user_id = $2`,
      [handoff.subscription_id, claim.user_id, outcome],
    );
  }
  await client.query(
    `DELETE FROM app.notification_handoffs
     WHERE job_id = $1 AND user_id = $2 AND lease_token = $3 AND worker_id = $4`,
    [...claimParameters(claim), workerId],
  );
  await summarizeDelivery(client, claim);
  return true;
}

// The operator must first prove that the identified worker process has stopped.
export function resolveStoppedWorkerHandoff(
  pool: Pool,
  workerId: string,
  claim: Claim,
) {
  return withOwnerTransaction(pool, claim.user_id, (client) =>
    recordHandoff(client, claim, workerId, "unknown"),
  );
}
