import "server-only";
import type { Pool, PoolClient } from "pg";
import { hasOwnerHandoff } from "../db/transaction.ts";
import type { Push, PushContent } from "../ports.ts";
import {
  beginHandoff,
  cancelDeliveries,
  recordHandoff,
  selectDevice,
  sendPush,
  summarizeDelivery,
} from "./delivery.ts";
import { inDispatchTransaction, withDispatchOwner } from "./owner-session.ts";
import {
  claimAutomationJob,
  deferClaim,
  deferContendedClaim,
  finishClaim,
  lockClaim,
  readEligibility,
  retryDelay,
  type Claim,
  type EligibleJob,
  type JobKind,
} from "./queue.ts";

export type AutomationHandlers = {
  planDigests?: (pool: Pool, stopping: AbortSignal) => Promise<number>;
  // These handlers run inside a SQL transaction under the owner lock. DB work only.
  generate?: (
    client: PoolClient,
    series: {
      ownerId: string;
      seriesId: string;
      listId: string;
      revision: number;
      limit: 100;
    },
  ) => Promise<Date | null>;
  writeDigest?: (client: PoolClient, job: EligibleJob) => Promise<void>;
  push?: {
    transport: Push;
    prepare: (client: PoolClient, job: EligibleJob) => Promise<PushContent>;
  };
};

const batchLimit = 25;

export async function dispatchAutomation(
  pool: Pool,
  workerId: string,
  handlers: AutomationHandlers,
  stopping: AbortSignal,
) {
  const planned = (await handlers.planDigests?.(pool, stopping)) ?? 0;
  const kinds: JobKind[] = [];
  if (handlers.generate) kinds.push("recurrence");
  if (handlers.push) kinds.push("due");
  if (handlers.writeDigest) kinds.push("digest");
  let processed = 0;
  for (; processed < batchLimit && !stopping.aborted; processed++) {
    const claim = await claimAutomationJob(pool, kinds);
    if (!claim) break;
    await processAutomationClaim(pool, workerId, handlers, claim);
  }
  return processed + planned;
}

export async function processAutomationClaim(
  pool: Pool,
  workerId: string,
  handlers: AutomationHandlers,
  claim: Claim,
) {
  const held = await withDispatchOwner(
    pool,
    claim.user_id,
    async (client, connection) => {
      const delivery = await inDispatchTransaction(client, async () => {
        if (await hasOwnerHandoff(client, claim.user_id)) {
          // The fence outlives a disconnected session. Leave its claim to recovery.
          return;
        }
        const locked = await lockClaim(client, claim);
        if (!locked) return;
        const checkedAt = performance.now();
        const job = await readEligibility(client, locked);
        if (!job) {
          await cancelDeliveries(client, claim);
          await finishClaim(client, claim, "cancelled");
          return;
        }
        if (job.kind === "recurrence") {
          await generate(client, job, handlers.generate);
          return;
        }
        if (job.kind === "digest" && job.digest_in_app)
          await handlers.writeDigest?.(client, job);
        const push = handlers.push;
        if (!push || (job.kind === "digest" && !job.digest_push)) {
          await cancelDeliveries(client, claim);
          await finishClaim(client, claim, "sent");
          return;
        }
        const device = await selectDevice(client, claim, !job.devices_selected);
        if (!device) {
          await summarizeDelivery(client, claim);
          return;
        }
        const message = await push.prepare(client, job);
        if (
          !(await beginHandoff(client, claim, workerId, device.subscription_id))
        )
          return;
        return {
          push: push.transport,
          startBy: checkedAt + job.eligibility_ms,
          message: {
            ...message,
            subscriptionId: device.subscription_id,
            encryptedSubscription: device.encrypted_subscription,
            encryptionKeyVersion: device.encryption_key_version,
            idempotencyKey: `${claim.id}:${device.subscription_id}`,
          },
        };
      });
      if (!delivery) return;
      const outcome = await sendPush(
        delivery.push,
        delivery.message,
        connection,
        delivery.startBy,
      );
      connection.throwIfAborted();
      await inDispatchTransaction(client, async () => {
        if (!(await recordHandoff(client, claim, workerId, outcome)))
          throw new Error("Dispatch handoff disappeared");
      });
    },
  );
  if (!held) await deferContendedClaim(pool, claim);
}

async function generate(
  client: PoolClient,
  job: EligibleJob,
  handler: AutomationHandlers["generate"],
) {
  if (!handler || !job.series_id || !job.list_id)
    throw new Error("Missing recurrence handler or scope");
  await client.query("SAVEPOINT recurrence_batch");
  let nextEvaluation: Date | null;
  try {
    nextEvaluation = await handler(client, {
      ownerId: job.user_id,
      seriesId: job.series_id,
      listId: job.list_id,
      revision: job.schedule_revision,
      limit: 100,
    });
  } catch {
    await client.query("ROLLBACK TO SAVEPOINT recurrence_batch");
    const attempts = job.attempts + 1;
    const delay = retryDelay(attempts);
    if (delay === null)
      await finishClaim(client, job, "failed", null, attempts);
    else await deferClaim(client, job, delay, attempts);
    return;
  }
  await client.query(
    `UPDATE app.recurrence_series SET next_evaluation_at_utc = $4
     WHERE user_id = $1 AND id = $2 AND schedule_revision = $3
       AND next_evaluation_at_utc IS DISTINCT FROM $4`,
    [job.user_id, job.series_id, job.schedule_revision, nextEvaluation],
  );
  await finishClaim(
    client,
    job,
    nextEvaluation ? "pending" : "sent",
    nextEvaluation,
    0,
  );
}
