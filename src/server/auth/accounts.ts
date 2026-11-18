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
import { withOwnerTransaction, withTransaction } from "../db/transaction.ts";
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

async function validateTimezone(
  db: Database,
  timezone: string,
): Promise<string> {
  const {
    rows: [zone],
  } = await db.query<{ name: string }>(
    `
    SELECT name FROM pg_catalog.pg_timezone_names
    WHERE lower(name) = lower($1) ORDER BY name = $1 DESC LIMIT 1`,
    [timezone],
  );
  if (!zone)
    throw new ApiError("VALIDATION_ERROR", {
      timezone: { message_key: "error.invalidField", params: {} },
    });
  return zone.name;
}

export async function registerAccount(
  db: Pool,
  input: z.infer<typeof registrationSchema>,
): Promise<void> {
  const [timezone, password] = await Promise.all([
    validateTimezone(db, input.timezone),
    hashPassword(input.password),
  ]);
  // users_initialize creates the protected Inbox and default preferences in this insert.
  await db.query(
    `INSERT INTO app.users (id, email, password_hash, display_name, locale, timezone)
      VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (email) DO NOTHING`,
    [
      randomUUID(),
      input.email,
      password,
      input.display_name,
      input.locale,
      timezone,
    ],
  );
}

export async function findCredentials(db: Pool, email: string) {
  const {
    rows: [row],
  } = await db.query<Account & { password_hash: string }>(
    `SELECT ${accountColumns}, password_hash FROM app.users WHERE email = $1`,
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
  secret: string,
  previous?: string,
) {
  const token = randomToken();
  const csrf = sessionCsrf(secret, token);
  await withTransaction(db, async (client) => {
    if (previous) await revokeSession(client, previous);
    await client.query(
      `INSERT INTO app.auth_sessions (id, user_id, token_hash, csrf_hash, expires_at)
      VALUES ($1, $2, $3, $4, transaction_timestamp() + interval '168 hours')`,
      [randomUUID(), userId, tokenHash(token), tokenHash(csrf)],
    );
  });
  return { token, csrf };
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
  return withOwnerTransaction(db, session.user.id, async (client) => {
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
    return account;
  });
}
