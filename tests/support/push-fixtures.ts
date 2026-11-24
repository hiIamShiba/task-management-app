import { createECDH, randomBytes, randomUUID } from "node:crypto";
import webPush from "web-push";
import type { PushSubscriptionInput } from "../../src/contracts/push.ts";
import { readPushConfig } from "../../src/server/push/config.ts";

export function pushFixture() {
  const vapid = webPush.generateVAPIDKeys();
  const env = {
    PUSH_VAPID_PUBLIC_KEY: vapid.publicKey,
    PUSH_VAPID_PRIVATE_KEY: vapid.privateKey,
    PUSH_VAPID_SUBJECT: "mailto:push-test@example.test",
    PUSH_ENCRYPTION_KEYS: JSON.stringify({
      1: randomBytes(32).toString("hex"),
      2: randomBytes(32).toString("hex"),
    }),
    PUSH_ENCRYPTION_VERSION: "1",
  };
  return {
    env,
    config: readPushConfig(env)!,
    nextConfig: readPushConfig({ ...env, PUSH_ENCRYPTION_VERSION: "2" })!,
  };
}

export function subscriptionFixture(): PushSubscriptionInput {
  return {
    endpoint: `https://fcm.googleapis.com/fcm/send/${randomUUID()}`,
    keys: {
      p256dh: createECDH("prime256v1").generateKeys().toString("base64url"),
      auth: randomBytes(16).toString("base64url"),
    },
  };
}
