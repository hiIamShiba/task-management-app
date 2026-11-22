import "server-only";
import { createECDH } from "node:crypto";

export type PushConfig = {
  vapid: { publicKey: string; privateKey: string; subject: string };
  keys: ReadonlyMap<number, Buffer>;
  activeVersion: number;
};

export function readPushConfig(
  env: Record<string, string | undefined> = process.env,
): PushConfig | null {
  const publicKey = env.PUSH_VAPID_PUBLIC_KEY;
  const privateKey = env.PUSH_VAPID_PRIVATE_KEY;
  const subject = env.PUSH_VAPID_SUBJECT;
  const secretKeys = env.PUSH_ENCRYPTION_KEYS;
  const version = env.PUSH_ENCRYPTION_VERSION;
  if (![publicKey, privateKey, subject, secretKeys, version].some(Boolean))
    return null;
  try {
    if (
      !publicKey ||
      !privateKey ||
      !subject ||
      !secretKeys ||
      !version ||
      !/^[A-Za-z0-9_-]{87}$/.test(publicKey) ||
      !/^[A-Za-z0-9_-]{43}$/.test(privateKey) ||
      !/^[1-9]\d{0,9}$/.test(version)
    )
      throw new Error();
    const contact = new URL(subject);
    if (
      !["mailto:", "https:"].includes(contact.protocol) ||
      !contact.pathname ||
      contact.hash ||
      contact.username ||
      contact.password
    )
      throw new Error();
    const ecdh = createECDH("prime256v1");
    ecdh.setPrivateKey(Buffer.from(privateKey, "base64url"));
    if (ecdh.getPublicKey().toString("base64url") !== publicKey)
      throw new Error();

    const raw: unknown = JSON.parse(secretKeys);
    if (!raw || typeof raw !== "object" || Array.isArray(raw))
      throw new Error();
    const keys = new Map<number, Buffer>();
    for (const [id, secret] of Object.entries(raw)) {
      if (
        !/^[1-9]\d{0,9}$/.test(id) ||
        Number(id) > 2_147_483_647 ||
        typeof secret !== "string" ||
        !/^[\da-fA-F]{64}$/.test(secret)
      )
        throw new Error();
      keys.set(Number(id), Buffer.from(secret, "hex"));
    }
    const activeVersion = Number(version);
    if (!keys.has(activeVersion)) throw new Error();
    return { vapid: { publicKey, privateKey, subject }, keys, activeVersion };
  } catch {
    throw new Error("Invalid push configuration");
  }
}
