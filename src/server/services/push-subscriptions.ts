import "server-only";
import { createHash, ECDH, randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import type { PushSubscriptionInput } from "../../contracts/push.ts";
import { ApiError } from "../api/errors.ts";
import { withAutomationOwnerTransaction } from "../db/transaction.ts";
import { readPushConfig, type PushConfig } from "../push/config.ts";
import { openSubscription, sealSubscription } from "../push/crypto.ts";
import { pushEndpoint } from "../push/endpoint.ts";

function invalid(field: string): never {
  throw new ApiError("VALIDATION_ERROR", {
    [field]: { message_key: "error.invalidField", params: {} },
  });
}

function canonicalSubscription(input: PushSubscriptionInput) {
  const url = pushEndpoint(input.endpoint);
  if (!url) invalid("endpoint");
  for (const [name, value] of Object.entries(input.keys)) {
    if (Buffer.from(value, "base64url").toString("base64url") !== value)
      invalid(`keys.${name}`);
  }
  try {
    const point = Buffer.from(input.keys.p256dh, "base64url");
    if (point[0] !== 4) throw new Error();
    ECDH.convertKey(point, "prime256v1");
  } catch {
    invalid("keys.p256dh");
  }
  return { ...input, endpoint: url.href };
}

export function createPushSubscriptionService(
  pool: Pool,
  authorize?: (client: PoolClient) => Promise<void>,
  getConfig = readPushConfig,
) {
  return {
    list: async (owner: string) => {
      const { rows } = await pool.query<{ id: string }>(
        "SELECT id FROM app.push_subscriptions WHERE user_id = $1 AND revoked_at IS NULL ORDER BY id",
        [owner],
      );
      return {
        items: rows,
        application_server_key: getConfig()?.vapid.publicKey ?? null,
      };
    },
    subscribe: (owner: string, input: PushSubscriptionInput) =>
      withAutomationOwnerTransaction(pool, owner, async (client) => {
        await authorize?.(client);
        const subscription = canonicalSubscription(input);
        const config = getConfig();
        if (!config) throw new ApiError("PUSH_UNAVAILABLE");
        const endpointHash = createHash("sha256")
          .update(subscription.endpoint)
          .digest("hex");
        const id = randomUUID();
        const result = await client.query<{ id: string }>(
          `INSERT INTO app.push_subscriptions (id,user_id,endpoint_hash,encrypted_subscription,encryption_key_version)
           VALUES ($1,$2,$3,$4,$5) ON CONFLICT (endpoint_hash) DO NOTHING RETURNING id`,
          [
            id,
            owner,
            endpointHash,
            sealSubscription(config, id, subscription),
            config.activeVersion,
          ],
        );
        if (result.rows[0]) return result.rows[0];
        const {
          rows: [current],
        } = await client.query<{ id: string }>(
          "SELECT id FROM app.push_subscriptions WHERE user_id = $1 AND endpoint_hash = $2 FOR UPDATE",
          [owner, endpointHash],
        );
        if (!current) throw new ApiError("PUSH_SUBSCRIPTION_CONFLICT");
        await client.query(
          `UPDATE app.push_subscriptions SET encrypted_subscription = $3, encryption_key_version = $4, revoked_at = NULL
           WHERE user_id = $1 AND id = $2`,
          [
            owner,
            current.id,
            sealSubscription(config, current.id, subscription),
            config.activeVersion,
          ],
        );
        return current;
      }),
    revoke: (owner: string, id: string) =>
      withAutomationOwnerTransaction(pool, owner, async (client) => {
        await authorize?.(client);
        const result = await client.query(
          `UPDATE app.push_subscriptions SET revoked_at = COALESCE(revoked_at, statement_timestamp()),
            encrypted_subscription = NULL WHERE user_id = $1 AND id = $2`,
          [owner, id],
        );
        if (!result.rowCount) throw new ApiError("NOT_FOUND");
        await client.query(
          `UPDATE app.notification_deliveries SET state = 'cancelled'
           WHERE user_id = $1 AND subscription_id = $2 AND state = 'pending'`,
          [owner, id],
        );
      }),
  };
}

export async function rotatePushSubscriptions(pool: Pool, config: PushConfig) {
  let count = 0;
  for (;;) {
    const { rows } = await pool.query<{ id: string; user_id: string }>(
      `SELECT id,user_id FROM app.push_subscriptions WHERE revoked_at IS NULL
         AND encryption_key_version <> $1 ORDER BY encryption_key_version,id LIMIT 100`,
      [config.activeVersion],
    );
    if (!rows.length) return count;
    for (const candidate of rows) {
      count += await withAutomationOwnerTransaction(
        pool,
        candidate.user_id,
        async (client) => {
          const {
            rows: [row],
          } = await client.query<{
            encrypted_subscription: Buffer;
            encryption_key_version: number;
          }>(
            `SELECT encrypted_subscription,encryption_key_version FROM app.push_subscriptions
           WHERE user_id = $1 AND id = $2 AND revoked_at IS NULL
             AND encryption_key_version <> $3 FOR UPDATE`,
            [candidate.user_id, candidate.id, config.activeVersion],
          );
          if (!row) return 0;
          const clear = openSubscription(
            config,
            candidate.id,
            row.encryption_key_version,
            row.encrypted_subscription,
          );
          await client.query(
            `UPDATE app.push_subscriptions SET encrypted_subscription = $3,encryption_key_version = $4
           WHERE user_id = $1 AND id = $2`,
            [
              candidate.user_id,
              candidate.id,
              sealSubscription(config, candidate.id, clear),
              config.activeVersion,
            ],
          );
          return 1;
        },
      );
    }
  }
}
