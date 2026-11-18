import "server-only";
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  randomUUID,
} from "node:crypto";
import type { PoolClient } from "pg";
import type { Locale } from "../../messages/locale.ts";

export type MailKind = "welcome" | "account_access" | "password_reset";
export type MailPayload = { to: string; locale: Locale; token?: string };

export function readMailKey(source = process.env): Buffer {
  const value = source.MAIL_OUTBOX_KEY;
  if (!value || !/^[0-9a-f]{64}$/i.test(value))
    throw new Error("Invalid account mail configuration; see .env.example");
  return Buffer.from(value, "hex");
}

function encrypt(key: Buffer, context: string, payload: MailPayload): Buffer {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(Buffer.from(context));
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(payload), "utf8"),
    cipher.final(),
  ]);
  return Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]);
}

export function decryptMail(
  key: Buffer,
  job: { id: string; kind: MailKind; encrypted_payload: Buffer },
): MailPayload {
  const body = job.encrypted_payload;
  const cipher = createDecipheriv("aes-256-gcm", key, body.subarray(0, 12));
  cipher.setAAD(Buffer.from(`${job.id}:${job.kind}`));
  cipher.setAuthTag(body.subarray(12, 28));
  return JSON.parse(
    Buffer.concat([cipher.update(body.subarray(28)), cipher.final()]).toString(
      "utf8",
    ),
  );
}

export async function enqueueMail(
  db: PoolClient,
  key: Buffer,
  userId: string,
  kind: MailKind,
  payload: MailPayload,
  expiresAt?: Date,
): Promise<void> {
  const id = randomUUID();
  await db.query(
    `INSERT INTO app.email_jobs (id, user_id, kind, encrypted_payload, expires_at)
      VALUES ($1, $2, $3, $4, COALESCE($5, clock_timestamp() + interval '24 hours'))`,
    [
      id,
      userId,
      kind,
      encrypt(key, `${id}:${kind}`, payload),
      expiresAt ?? null,
    ],
  );
}
