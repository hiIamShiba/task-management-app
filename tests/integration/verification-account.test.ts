import { randomUUID } from "node:crypto";
import pg from "pg";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, expect, it } from "vitest";
import {
  cleanupExpiredVerificationAccounts,
  cleanupVerificationAccount,
  provisionVerificationAccount,
} from "../../scripts/verification-account.ts";
import { createAuthHandlers } from "../../src/server/auth/handlers.ts";
import { randomToken, tokenHash } from "../../src/server/auth/tokens.ts";
import { createDisposableDatabase } from "../support/disposable-database.mjs";

let database: Awaited<ReturnType<typeof createDisposableDatabase>>;
let operator: pg.Pool;
const config = {
  origin: "http://localhost:3000",
  secret: "disposable-database-secret-with-32-bytes",
  secure: false,
};
const auth = createAuthHandlers(
  async () => database.pool,
  () => config,
  () => Buffer.alloc(32),
);

beforeAll(async () => {
  database = await createDisposableDatabase(process.env);
  operator = new pg.Pool({ connectionString: database.migrationUrl });
});

afterAll(async () => {
  await operator?.end();
  await database?.dispose();
});

const request = (
  route: string,
  init?: ConstructorParameters<typeof NextRequest>[1],
) => new NextRequest(`${config.origin}/api/v1/auth/${route}`, init);

async function anonymousPost(route: string, body: unknown) {
  const response = await auth.csrf(request("csrf"));
  const csrf = (await response.json()).csrf_token;
  return request(route, {
    method: "POST",
    headers: {
      origin: config.origin,
      "x-csrf-token": csrf,
      cookie: `task_csrf_dev=${csrf}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

function me(session: string) {
  return auth.me(request("me", { headers: { cookie: session } }));
}

it("allows one concurrent verifier login and deletes the exact account and dependent records", async () => {
  const id = randomUUID();
  const credential = await provisionVerificationAccount(
    operator,
    id,
    "verifier@example.test",
  );

  expect(
    (
      await auth.requestReset(
        await anonymousPost("password-reset/request", {
          email: credential.email,
        }),
      )
    ).status,
  ).toBe(202);
  expect(
    (
      await database.pool.query(
        "SELECT 1 FROM app.password_reset_tokens WHERE user_id = $1",
        [id],
      )
    ).rowCount,
  ).toBe(0);
  expect(
    (
      await database.pool.query(
        "SELECT 1 FROM app.email_jobs WHERE user_id = $1",
        [id],
      )
    ).rowCount,
  ).toBe(0);

  const logins = await Promise.all(
    [1, 2].map(async () =>
      auth.login(await anonymousPost("login", credential)),
    ),
  );
  expect(logins.map(({ status }) => status).sort()).toEqual([200, 401]);
  const session = logins
    .find(({ status }) => status === 200)!
    .headers.getSetCookie()
    .find((value) => value.startsWith("task_session_dev="))!
    .split(";", 1)[0];
  expect((await me(session)).status).toBe(200);

  const {
    rows: [bounded],
  } = await operator.query(
    `SELECT s.expires_at <= v.expires_at AND v.consumed_at IS NOT NULL AS valid
     FROM app.auth_sessions s JOIN app.verification_accounts v USING (user_id)
     WHERE user_id = $1`,
    [id],
  );
  expect(bounded.valid).toBe(true);
  // Simulate records left behind by an interrupted or earlier verification run.
  await operator.query(
    `INSERT INTO app.password_reset_tokens (id, user_id, token_hash, expires_at)
      VALUES ($1, $2, $3, now() + interval '30 minutes')`,
    [randomUUID(), id, tokenHash(randomToken())],
  );
  await operator.query(
    `INSERT INTO app.email_jobs (id, user_id, kind, expires_at, state)
      VALUES ($1, $2, 'password_reset', now() + interval '30 minutes', 'cancelled')`,
    [randomUUID(), id],
  );
  await expect(
    database.pool.query("SELECT app.cleanup_verification_account($1)", [id]),
  ).rejects.toMatchObject({ code: "42501" });
  await cleanupVerificationAccount(operator, id);
  await cleanupVerificationAccount(operator, id);
  expect((await me(session)).status).toBe(401);
  expect(
    (await auth.login(await anonymousPost("login", credential))).status,
  ).toBe(401);
});

it("denies expired unused credentials and sweeps interrupted accounts without touching ordinary users", async () => {
  const [expired, ordinary, live] = [randomUUID(), randomUUID(), randomUUID()];
  const credential = await provisionVerificationAccount(
    operator,
    expired,
    "verifier@example.test",
  );
  await provisionVerificationAccount(operator, live, "verifier@example.test");
  await operator.query(
    "INSERT INTO app.users (id, email, display_name, password_hash) VALUES ($1, $2, 'Ordinary', 'fixture')",
    [ordinary, `${ordinary}@example.test`],
  );
  await operator.query(
    "UPDATE app.verification_accounts SET expires_at = now() - interval '1 second' WHERE user_id = $1",
    [expired],
  );
  expect(
    (await auth.login(await anonymousPost("login", credential))).status,
  ).toBe(401);
  await expect(cleanupVerificationAccount(operator, ordinary)).rejects.toThrow(
    "cleanup incomplete",
  );
  expect(await cleanupExpiredVerificationAccounts(operator)).toBe(1);
  expect(await cleanupExpiredVerificationAccounts(operator)).toBe(0);
  expect(
    (await operator.query("SELECT 1 FROM app.users WHERE id = $1", [expired]))
      .rowCount,
  ).toBe(0);
  expect(
    (
      await operator.query(
        "SELECT 1 FROM app.users WHERE id = ANY($1::uuid[])",
        [[ordinary, live]],
      )
    ).rowCount,
  ).toBe(2);
});
