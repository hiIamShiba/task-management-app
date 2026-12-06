import { randomUUID } from "node:crypto";
import pg from "pg";
import { databaseUrl } from "../database/provision.mjs";
import { loginSchema } from "../src/contracts/auth.ts";
import { loopbackHosts } from "../src/server/auth/config.ts";
import { hashPassword } from "../src/server/auth/password.ts";
import { randomToken } from "../src/server/auth/tokens.ts";

export function verificationPool() {
  const url = databaseUrl(
    process.env.VERIFICATION_DATABASE_URL,
    "task_app_verifier",
  );
  const sslModes = url.searchParams.getAll("sslmode");
  if (sslModes.length > 1)
    throw new Error("Verification database SSL mode must be unambiguous");
  if (
    !loopbackHosts.includes(url.hostname) &&
    (sslModes[0] !== "verify-full" ||
      process.env.NODE_TLS_REJECT_UNAUTHORIZED === "0")
  ) {
    throw new Error("Remote verification database requires verify-full TLS");
  }
  const pool = new pg.Pool({
    connectionString: url.href,
    connectionTimeoutMillis: 5_000,
    statement_timeout: 15_000,
    lock_timeout: 5_000,
    max: 1,
    application_name: "task-app-verification",
  });
  pool.on("error", () =>
    console.error("Verification database connection failed"),
  );
  return pool;
}

export async function provisionVerificationAccount(
  db: pg.Pool,
  id: string,
  mailbox: string,
) {
  const separator = mailbox.lastIndexOf("@");
  const address = `${mailbox.slice(0, separator)}+release-${id}${mailbox.slice(separator)}`;
  const input = loginSchema.safeParse({
    email: address,
    password: randomToken(),
  });
  if (!input.success) throw new Error("Invalid verification mailbox");
  await db.query("SELECT app.provision_verification_account($1, $2, $3)", [
    id,
    input.data.email,
    await hashPassword(input.data.password),
  ]);
  return input.data;
}

export async function cleanupVerificationAccount(db: pg.Pool, id: string) {
  const {
    rows: [result],
  } = await db.query<{ cleaned: boolean }>(
    "SELECT app.cleanup_verification_account($1) AS cleaned",
    [id],
  );
  if (!result.cleaned)
    throw new Error("Verification account cleanup incomplete");
}

export async function cleanupExpiredVerificationAccounts(db: pg.Pool) {
  const { rows } = await db.query<{ id: string }>(
    "SELECT app.expired_verification_accounts() AS id",
  );
  let failures = 0;
  for (const { id } of rows) {
    try {
      await cleanupVerificationAccount(db, id);
    } catch {
      failures++;
    }
  }
  if (failures)
    throw new Error("Expired verification account cleanup incomplete");
  return rows.length;
}

export async function withVerificationAccount<T>(
  mailbox: string,
  action: (
    id: string,
    credential: { email: string; password: string },
  ) => Promise<T>,
) {
  const db = verificationPool();
  const id = randomUUID();
  try {
    // Retry cleanup for prior interruptions before issuing a new credential.
    await cleanupExpiredVerificationAccounts(db);
    try {
      const credential = await provisionVerificationAccount(db, id, mailbox);
      return await action(id, credential);
    } finally {
      await cleanupVerificationAccount(db, id);
    }
  } finally {
    await db.end();
  }
}
