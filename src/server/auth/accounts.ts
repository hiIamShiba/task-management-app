import "server-only";
import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import type { z } from "zod";
import type {
  Account,
  mePatchSchema,
  registrationSchema,
} from "../../contracts/auth.ts";
import { ApiError } from "../api/errors.ts";
import { requireVersion } from "../api/preconditions.ts";
import {
  withAutomationOwnerTransaction,
  withOwnerTransaction,
  withTransaction,
} from "../db/transaction.ts";
import { validateTimezone } from "../db/timezone.ts";
import { enqueueMail } from "../mail/outbox.ts";
import { replanDigest } from "../notifications/digest-plan.ts";
import { hashPassword } from "./password.ts";
import {
  equalToken,
  isSessionToken,
  keyedToken,
  randomToken,
  tokenHash,
} from "./tokens.ts";

type Session = { user: Account; csrfHash: string };
type Database = Pool | PoolClient;
const active = `revoked_at IS NULL AND expires_at > clock_timestamp()
  AND last_seen_at > clock_timestamp() - interval '24 hours'`;
const accountColumns = "id, email, display_name, locale, timezone, version";

export async function loadSession(
  db: Database,
  token: string,
  secret: string,
  touch = false,
): Promise<Session | null> {
  if (!isSessionToken(token)) return null;
  const {
    rows: [row],
  } = await db.query<Account & { csrf_hash: string }>(
    `
    WITH verified AS (
      ${
        touch
          ? `UPDATE app.auth_sessions SET last_seen_at = GREATEST(last_seen_at, clock_timestamp())
        WHERE token_hash = $1 AND csrf_hash = $2 AND ${active} RETURNING user_id, csrf_hash`
          : `SELECT user_id, csrf_hash FROM app.auth_sessions WHERE token_hash = $1 AND csrf_hash = $2 AND ${active}`
      }
    )
    SELECT ${accountColumns}, verified.csrf_hash FROM verified
    JOIN app.users ON app.users.id = verified.user_id`,
    [tokenHash(token), tokenHash(sessionCsrf(secret, token))],
  );
  if (!row) return null;
  const { csrf_hash: csrfHash, ...user } = row;
  return { user, csrfHash };
}

export async function registerAccount(
  db: Pool,
  input: z.infer<typeof registrationSchema>,
  mailKey: Buffer,
): Promise<void> {
  const [timezone, password] = await Promise.all([
    validateTimezone(db, input.timezone),
    hashPassword(input.password),
  ]);
  await withTransaction(db, async (client) => {
    // users_initialize creates the Inbox and preferences in this same transaction.
    const {
      rows: [created],
    } = await client.query<Pick<Account, "id" | "locale">>(
      `INSERT INTO app.users (id, email, password_hash, display_name, locale, timezone)
        VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (email) DO NOTHING
        RETURNING id, locale`,
      [
        randomUUID(),
        input.email,
        password,
        input.display_name,
        input.locale,
        timezone,
      ],
    );
    // A fresh snapshot sees the winner when a concurrent insert caused the conflict.
    const account =
      created ??
      (
        await client.query<Pick<Account, "id" | "locale">>(
          `SELECT id, locale FROM app.users WHERE email = $1
            AND NOT EXISTS (SELECT 1 FROM app.verification_accounts WHERE user_id = app.users.id)`,
          [input.email],
        )
      ).rows[0];
    // The operator's verification mailbox does not participate in account email.
    if (!account) return;
    await enqueueMail(
      client,
      mailKey,
      account.id,
      created ? "welcome" : "account_access",
      {
        to: input.email,
        locale: account.locale,
      },
    );
  });
}

export async function findCredentials(db: Pool, email: string) {
  const {
    rows: [row],
  } = await db.query<Account & { password_hash: string }>(
    `SELECT ${accountColumns}, password_hash FROM app.users WHERE email = $1
      AND NOT EXISTS (
        SELECT 1 FROM app.verification_accounts
        WHERE user_id = app.users.id
          AND (consumed_at IS NOT NULL OR expires_at <= clock_timestamp())
      )`,
    [email],
  );
  if (!row) return null;
  const { password_hash: passwordHash, ...user } = row;
  return { user, passwordHash };
}

export const sessionCsrf = (secret: string, token: string) =>
  keyedToken(secret, "session-csrf", token);

export async function createSession(
  db: Pool,
  userId: string,
  passwordHash: string,
  secret: string,
  previous?: string,
) {
  const token = randomToken();
  const csrf = sessionCsrf(secret, token);
  const user = await withOwnerTransaction(db, userId, async (client) => {
    // Recheck under the same owner lock used by password reset.
    const {
      rows: [account],
    } = await client.query<Account>(
      `SELECT ${accountColumns} FROM app.users WHERE id = $1 AND password_hash = $2`,
      [userId, passwordHash],
    );
    if (!account) throw new ApiError("INVALID_CREDENTIALS");
    const {
      rows: [verification],
    } = await client.query<{ expires_at: Date | null; blocked: boolean }>(
      `WITH consumed AS (
        UPDATE app.verification_accounts SET consumed_at = clock_timestamp()
        WHERE user_id = $1 AND consumed_at IS NULL AND expires_at > clock_timestamp()
        RETURNING expires_at
      )
      SELECT (SELECT expires_at FROM consumed) AS expires_at,
        EXISTS (SELECT 1 FROM app.verification_accounts WHERE user_id = $1)
        AND NOT EXISTS (SELECT 1 FROM consumed) AS blocked`,
      [userId],
    );
    if (verification.blocked) throw new ApiError("INVALID_CREDENTIALS");
    if (previous) await revokeSession(client, previous);
    await client.query(
      `INSERT INTO app.auth_sessions (id, user_id, token_hash, csrf_hash, expires_at)
      VALUES ($1, $2, $3, $4, COALESCE($5, transaction_timestamp() + interval '168 hours'))`,
      [
        randomUUID(),
        userId,
        tokenHash(token),
        tokenHash(csrf),
        verification.expires_at,
      ],
    );
    return account;
  });
  return { user, token, csrf };
}

export async function revokeSession(
  db: Database,
  token: string,
): Promise<void> {
  const result = await db.query(
    `UPDATE app.auth_sessions SET revoked_at = clock_timestamp()
    WHERE token_hash = $1 AND ${active}`,
    [tokenHash(token)],
  );
  if (result.rowCount !== 1) throw new ApiError("UNAUTHORIZED");
}

export function requireSessionCsrf(
  session: Session,
  csrf: string | null,
): void {
  if (!isSessionToken(csrf) || !equalToken(session.csrfHash, tokenHash(csrf)))
    throw new ApiError("FORBIDDEN");
}

export async function updateAccount(
  db: Pool,
  token: string,
  secret: string,
  session: Session,
  csrf: string | null,
  ifMatch: string | null,
  patch: z.infer<typeof mePatchSchema>,
): Promise<Account> {
  return withAutomationOwnerTransaction(db, session.user.id, async (client) => {
    const current = await loadSession(client, token, secret, true);
    if (!current) throw new ApiError("UNAUTHORIZED");
    requireSessionCsrf(current, csrf);
    requireVersion(ifMatch, current.user.version);
    const timezone =
      patch.timezone === undefined
        ? null
        : await validateTimezone(client, patch.timezone);
    const {
      rows: [account],
    } = await client.query<Account>(
      `UPDATE app.users SET
      display_name = COALESCE($2, display_name), locale = COALESCE($3, locale), timezone = COALESCE($4, timezone)
      WHERE id = $1 RETURNING ${accountColumns}`,
      [
        current.user.id,
        patch.display_name ?? null,
        patch.locale ?? null,
        timezone,
      ],
    );
    if (account.timezone !== current.user.timezone)
      await replanDigest(client, current.user.id);
    return account;
  });
}
