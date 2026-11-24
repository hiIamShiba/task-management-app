import "server-only";
import { createHash } from "node:crypto";
import { request as httpsRequest } from "node:https";
import webPush from "web-push";
import type { Push, PushOutcome } from "../ports.ts";
import type { PushConfig } from "./config.ts";
import { openSubscription } from "./crypto.ts";
import { publicPushLookup, pushEndpoint } from "./endpoint.ts";

export function pushStatus(status: number): PushOutcome {
  if (status >= 200 && status < 300) return "accepted";
  if (status === 404 || status === 410) return "revoked";
  if (status === 429 || status === 503) return "retryable";
  if (status >= 300 && status < 500) return "rejected";
  return "unknown";
}

export function createWebPushTransport(config: PushConfig): Push {
  return {
    send(message, signal) {
      if (signal.aborted) return Promise.resolve("unknown");
      const { notification } = message;
      if (!notification) return Promise.resolve("rejected");
      const remaining = Date.parse(notification.expiresAt) - Date.now();
      if (remaining <= 0) return Promise.resolve("rejected");
      try {
        const subscription = openSubscription(
          config,
          message.subscriptionId,
          message.encryptionKeyVersion,
          message.encryptedSubscription,
        );
        const endpoint = pushEndpoint(subscription.endpoint);
        if (!endpoint) return Promise.resolve("rejected");
        const { title, body, path } = notification;
        const tag = createHash("sha256")
          .update(message.idempotencyKey)
          .digest("base64url")
          .slice(0, 32);
        const details = webPush.generateRequestDetails(
          subscription,
          JSON.stringify({ title, body, path, tag }),
          {
            contentEncoding: "aes128gcm",
            vapidDetails: config.vapid,
            TTL: Math.floor(remaining / 1000),
            topic: tag,
          },
        );
        const expires = AbortSignal.any([
          signal,
          AbortSignal.timeout(remaining),
        ]);
        // Native HTTPS uses this validated URL and does not follow redirects.
        return new Promise<PushOutcome>((resolve) => {
          const request = httpsRequest(
            endpoint,
            {
              method: details.method,
              headers: details.headers,
              lookup: publicPushLookup,
              agent: false,
              signal: expires,
            },
            (response) => {
              resolve(pushStatus(response.statusCode ?? 0));
              response.destroy();
            },
          );
          request.on("error", (error: NodeJS.ErrnoException) =>
            resolve(
              error.code === "PUSH_ADDRESS_REJECTED" ? "rejected" : "unknown",
            ),
          );
          request.end(details.body);
        });
      } catch {
        return Promise.resolve("rejected");
      }
    },
  };
}
