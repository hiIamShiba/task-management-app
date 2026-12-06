import "server-only";
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import type { Locale } from "../../messages/locale.ts";
import { ApiError } from "../api/errors.ts";
import { withOwnerTransaction } from "../db/transaction.ts";
import { enqueueMail } from "../mail/outbox.ts";
import { hashPassword } from "./password.ts";
import { randomToken, tokenHash } from "./tokens.ts";

export async function requestPasswordReset(
  db: Pool,
  email: string,
  mailKey: Buffer,
) {
  const {
    rows: [account],
  } = await db.query<{ id: string }>(
    "SELECT id FROM app.users WHERE email = $1",
    [email],
  );
  const owner = account?.id ?? randomUUID();
  await withOwnerTransaction(db, owner, async (client) => {
    const {
      rows: [user],
    } = await client.query<{ locale: Locale }>(
      `SELECT locale FROM app.users WHERE id = $1 AND email = $2
        AND NOT EXISTS (SELECT 1 FROM app.verification_accounts WHERE user_id = $1)`,
      [owner, email],
    );
    const token = randomToken();
    const {
      rows: [expiry],
    } = await client.query<{ expires_at: Date }>(
      "SELECT clock_timestamp() + interval '30 minutes' AS expires_at",
    );
    // Exercise the real outbox for every address. The worker can only see committed jobs.
    if (!user) {
      await client.query("SAVEPOINT reset_intake");
      await client.query(
        "SET CONSTRAINTS app.email_jobs_user_id_fkey DEFERRED",
      );
    }
    await enqueueMail(
      client,
      mailKey,
      owner,
      "password_reset",
      {
        to: email,
        locale: user?.locale ?? "vi",
        token,
      },
      expiry.expires_at,
    );
    if (!user) {
      await client.query("ROLLBACK TO SAVEPOINT reset_intake");
      return;
    }
    await client.query(
      `INSERT INTO app.password_reset_tokens (id, user_id, token_hash, expires_at)
       VALUES ($1, $2, $3, $4)`,
      [randomUUID(), owner, tokenHash(token), expiry.expires_at],
    );
  });
}

export async function resetPassword(db: Pool, token: string, password: string) {
  const hash = tokenHash(token);
  const available = "used_at IS NULL AND expires_at > clock_timestamp()";
  const {
    rows: [reset],
  } = await db.query<{ user_id: string }>(
    `SELECT user_id FROM app.password_reset_tokens WHERE token_hash = $1 AND ${available}`,
    [hash],
  );
  if (!reset) throw new ApiError("RESET_LINK_INVALID");

  const replacement = await hashPassword(password);
  await withOwnerTransaction(db, reset.user_id, async (client) => {
    const consumed = await client.query(
      `UPDATE app.password_reset_tokens SET used_at = clock_timestamp()
        WHERE token_hash = $1 AND user_id = $2 AND ${available}`,
      [hash, reset.user_id],
    );
    if (consumed.rowCount !== 1) throw new ApiError("RESET_LINK_INVALID");
    await client.query(
      "UPDATE app.users SET password_hash = $2 WHERE id = $1",
      [reset.user_id, replacement],
    );
    await client.query(
      `UPDATE app.auth_sessions SET revoked_at = clock_timestamp()
        WHERE user_id = $1 AND revoked_at IS NULL`,
      [reset.user_id],
    );
    await client.query(
      `UPDATE app.password_reset_tokens SET used_at = clock_timestamp()
        WHERE user_id = $1 AND ${available}`,
      [reset.user_id],
    );
    await client.query(
      `UPDATE app.email_jobs
        SET state = CASE state WHEN 'sending' THEN 'unknown' ELSE 'cancelled' END,
            encrypted_payload = NULL, lease_until = NULL
        WHERE user_id = $1 AND kind = 'password_reset' AND state IN ('pending', 'sending')`,
      [reset.user_id],
    );
  });
}
