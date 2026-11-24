import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import {
  pushSubscriptionSchema,
  type PushSubscriptionInput,
} from "../../contracts/push.ts";
import type { PushConfig } from "./config.ts";

const ivLength = 12;
const tagLength = 16;
const associatedData = (id: string, version: number) =>
  `push-subscription:${id}:${version}`;

function keyFor(config: PushConfig, version: number) {
  const key = config.keys.get(version);
  if (!key) throw new Error("Push encryption key unavailable");
  return key;
}

export function sealSubscription(
  config: PushConfig,
  id: string,
  subscription: PushSubscriptionInput,
) {
  const iv = randomBytes(ivLength);
  const version = config.activeVersion;
  const cipher = createCipheriv("aes-256-gcm", keyFor(config, version), iv);
  cipher.setAAD(Buffer.from(associatedData(id, version)));
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(subscription)),
    cipher.final(),
  ]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]);
}

export function openSubscription(
  config: PushConfig,
  id: string,
  version: number,
  encrypted: Buffer,
) {
  const tagEnd = ivLength + tagLength;
  const decipher = createDecipheriv(
    "aes-256-gcm",
    keyFor(config, version),
    encrypted.subarray(0, ivLength),
  );
  decipher.setAAD(Buffer.from(associatedData(id, version)));
  decipher.setAuthTag(encrypted.subarray(ivLength, tagEnd));
  const contents = Buffer.concat([
    decipher.update(encrypted.subarray(tagEnd)),
    decipher.final(),
  ]);
  return pushSubscriptionSchema.parse(JSON.parse(contents.toString("utf8")));
}
