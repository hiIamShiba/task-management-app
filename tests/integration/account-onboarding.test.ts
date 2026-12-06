import { randomBytes, randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createAuthHandlers } from "../../src/server/auth/handlers.ts";
import { tokenHash } from "../../src/server/auth/tokens.ts";
import { withOwnerTransaction } from "../../src/server/db/transaction.ts";
import { dispatchAccountMail } from "../../src/server/mail/dispatch.ts";
import type { Mail } from "../../src/server/ports.ts";
import { createDisposableDatabase } from "../support/disposable-database.mjs";
import { FakeMail } from "../support/fakes.ts";

const config = {
  origin: "https://tasks.example.test",
  secret: "test-auth-secret-longer-than-thirty-two-bytes",
  secure: true,
  ipHeader: "x-task-client-ip",
};
const password = "A strong onboarding password 🌿";
const mailKey = randomBytes(32);
const address = () => `${randomUUID()}@example.test`;

describe("M05 account onboarding", () => {
  let database: Awaited<ReturnType<typeof createDisposableDatabase>>;
  let activeMailKey = mailKey;
  const routes = createAuthHandlers(
    async () => database.pool,
    () => config,
    () => activeMailKey,
  );
  beforeAll(async () => {
    database = await createDisposableDatabase(process.env);
  });
  afterAll(async () => {
    await database?.dispose();
  });

  async function call(
    route: keyof typeof routes,
    body?: unknown,
    session?: string,
    overrides?: Record<string, string>,
  ) {
    const headers = {
      origin: config.origin,
      "x-task-client-ip": "192.0.2.19",
      ...(session ? { cookie: session } : {}),
    };
    const csrf = await routes.csrf(new NextRequest(config.origin, { headers }));
    const { csrf_token } = await csrf.json();
    return routes[route](
      new NextRequest(config.origin, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          ...headers,
          cookie: session ?? `__Host-task_csrf=${csrf_token}`,
          "x-csrf-token": csrf_token,
          "content-type": "application/json",
          ...overrides,
        },
        body: body === undefined ? null : JSON.stringify(body),
      }),
    );
  }

  const register = (email: string, locale = "en") =>
    call("register", {
      email,
      password,
      display_name: "Casey Nguyễn",
      locale,
      timezone: "Asia/Ho_Chi_Minh",
    });
  const dispatch = (mail: Mail) =>
    dispatchAccountMail(
      database.pool,
      mailKey,
      config.origin,
      mail,
      new AbortController().signal,
    );
  async function capturedReset(email: string) {
    const mail = new FakeMail();
    await dispatch(mail);
    const reset = mail.sent.find(
      (message) => message.to === email && message.text.includes("#token="),
    );
    const link = reset?.text
      .split("\n")
      .find((line) => line.startsWith(config.origin));
    expect(link).toBeDefined();
    const url = new URL(link!);
    expect(url.origin).toBe(config.origin);
    expect(url.pathname).toBe("/reset-password");
    expect(url.search).toBe("");
    const token = url.hash.slice("#token=".length);
    expect(token).toMatch(/^[\w-]{43}$/);
    return token;
  }
  async function singleJob(email: string) {
    const {
      rows: [job],
    } = await database.pool.query(
      `SELECT email_jobs.* FROM app.email_jobs JOIN app.users ON users.id = email_jobs.user_id
       WHERE users.email = $1`,
      [email],
    );
    return job;
  }
  async function waitForOwnerLock(count: number) {
    await vi.waitFor(async () => {
      const {
        rows: [waiting],
      } = await database.pool.query(
        `SELECT count(*)::int AS count FROM pg_stat_activity
         WHERE datname = current_database() AND wait_event = 'advisory'`,
      );
      expect(waiting.count).toBe(count);
    });
  }

  it("durably queues account instructions for both new and duplicate registration", async () => {
    const email = address();
    for (const response of await Promise.all([
      register(email),
      register(email),
    ])) {
      expect(response.status).toBe(202);
      expect(await response.json()).toEqual({ message_key: "auth.checkEmail" });
      expect(response.headers.getSetCookie()).toEqual([]);
    }
    const { rows } = await database.pool.query<{
      kind: string;
      encrypted_payload: Buffer;
    }>(
      `SELECT kind, encrypted_payload FROM app.email_jobs
      JOIN app.users ON users.id = email_jobs.user_id
      WHERE users.email = $1 ORDER BY kind`,
      [email],
    );
    expect(rows.map(({ kind }) => kind)).toEqual(["account_access", "welcome"]);
    for (const job of rows) {
      expect(job.encrypted_payload).toBeInstanceOf(Buffer);
      expect(job.encrypted_payload.includes(email)).toBe(false);
    }
    const mail = new FakeMail();
    await dispatch(mail);
    const instructions = mail.sent.filter(({ to }) => to === email);
    expect(instructions.map(({ subject }) => subject).sort()).toEqual([
      "Access your Task Management account",
      "Welcome to Task Management",
    ]);
    expect(
      instructions.every(({ text }) => text.includes(`${config.origin}/login`)),
    ).toBe(true);
  });

  it("accepts reset requests generically and revokes every session when one concurrent consumer succeeds", async () => {
    const email = address();
    expect((await register(email)).status).toBe(202);
    async function login(value: string) {
      return call("login", { email, password: value });
    }
    const sessions = await Promise.all([login(password), login(password)]);
    const cookies = sessions.map((response) => {
      expect(response.status).toBe(200);
      return response.headers
        .getSetCookie()
        .find((value) => value.startsWith("__Host-task_session="))!
        .split(";")[0];
    });
    for (const candidate of [address(), email]) {
      const response = await call("requestReset", { email: candidate });
      expect(response.status).toBe(202);
      expect(await response.json()).toEqual({
        message_key: "auth.resetRequested",
      });
    }
    const { rows } = await database.pool.query<{ encrypted_payload: Buffer }>(
      "SELECT id, kind, encrypted_payload FROM app.email_jobs WHERE kind = 'password_reset'",
    );
    expect(rows).toHaveLength(1);
    const token = await capturedReset(email);
    expect(rows[0].encrypted_payload.includes(token)).toBe(false);
    const {
      rows: [stored],
    } = await database.pool.query(
      "SELECT user_id, token_hash FROM app.password_reset_tokens",
    );
    expect(stored.token_hash).toBe(tokenHash(token));
    const nextPassword = "This is my new onboarding password";
    const submit = () =>
      call("confirmReset", { token, password: nextPassword });
    const queued: Promise<Response>[] = [];
    await withOwnerTransaction(database.pool, stored.user_id, async () => {
      queued.push(submit());
      await waitForOwnerLock(1);
      queued.push(submit(), login(password));
      await waitForOwnerLock(3);
    });
    const [winner, invalid, staleLogin] = await Promise.all(queued);
    expect(winner.status).toBe(204);
    expect(invalid.status).toBe(422);
    expect(staleLogin.status).toBe(401);
    expect(await invalid.json()).toMatchObject({
      error: { code: "RESET_LINK_INVALID" },
    });
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect((await submit()).status).toBe(422);
      expect(errorLog).toHaveBeenCalledOnce();
      expect(JSON.stringify(errorLog.mock.calls)).not.toContain(token);
    } finally {
      errorLog.mockRestore();
    }
    for (const session of cookies)
      expect((await call("me", undefined, session)).status).toBe(401);
    expect((await login(password)).status).toBe(401);
    expect((await login(nextPassword)).status).toBe(200);
  });

  it("rejects invalid registration and reset inputs, foreign origins, and missing CSRF", async () => {
    const email = address();
    expect((await register("not-an-email")).status).toBe(422);
    expect(
      (
        await call("register", {
          email,
          password: "short",
          display_name: "Casey",
          locale: "vi",
          timezone: "UTC",
        })
      ).status,
    ).toBe(422);
    for (const [route, body] of [
      ["requestReset", { email }],
      ["confirmReset", { token: "t".repeat(43), password }],
    ] as const) {
      expect(
        (await call(route, body, undefined, { origin: "https://foreign.test" }))
          .status,
      ).toBe(403);
      expect(
        (await call(route, body, undefined, { "x-csrf-token": "" })).status,
      ).toBe(403);
    }
    expect(
      (await call("requestReset", { email, extra: "rejected" })).status,
    ).toBe(422);
    expect(
      (await call("confirmReset", { token: "t".repeat(43), password: "short" }))
        .status,
    ).toBe(422);
    for (let attempt = 0; attempt < 5; attempt++)
      expect((await call("requestReset", { email })).status).toBe(202);
    const throttled = await call("requestReset", {
      email: email.toUpperCase(),
    });
    expect(throttled.status).toBe(429);
    expect(Number(throttled.headers.get("Retry-After"))).toBeGreaterThan(0);
  });

  it("limits reset confirmations per IP without consuming the reset link", async () => {
    const email = address();
    const client = { "x-task-client-ip": "192.0.2.20" };
    expect((await register(email)).status).toBe(202);
    expect(
      (await call("requestReset", { email }, undefined, client)).status,
    ).toBe(202);
    const token = await capturedReset(email);
    const confirm = (candidate: string, headers = client) =>
      call("confirmReset", { token: candidate, password }, undefined, headers);

    for (let attempt = 0; attempt < 20; attempt++) {
      const response = await confirm(randomBytes(32).toString("base64url"));
      expect(response.status).toBe(422);
      expect(await response.json()).toMatchObject({
        error: { code: "RESET_LINK_INVALID" },
      });
    }
    const throttled = await confirm(token);
    expect(throttled.status).toBe(429);
    expect(await throttled.json()).toMatchObject({
      error: { code: "RATE_LIMITED" },
    });
    expect(Number(throttled.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(
      (await confirm(token, { "x-task-client-ip": "192.0.2.21" })).status,
    ).toBe(204);
  });

  it("rolls back accounts and reset tokens when the encrypted queue write fails", async () => {
    const newAddress = address();
    const existing = address();
    expect((await register(existing)).status).toBe(202);
    activeMailKey = Buffer.alloc(0);
    try {
      for (const response of [
        await register(newAddress),
        await call("requestReset", { email: existing }),
        await call("requestReset", { email: newAddress }),
      ]) {
        expect(response.status).toBe(503);
        expect(await response.json()).toMatchObject({
          error: { code: "MAIL_UNAVAILABLE" },
        });
      }
    } finally {
      activeMailKey = mailKey;
    }
    expect((await call("login", { email: newAddress, password })).status).toBe(
      401,
    );
    const { rowCount } = await database.pool.query(
      `SELECT token.id FROM app.password_reset_tokens AS token
       JOIN app.users ON users.id = token.user_id WHERE users.email = $1`,
      [existing],
    );
    expect(rowCount).toBe(0);
  });

  it("returns the same reset failure when PostgreSQL refuses the outbox insert", async () => {
    const existing = address();
    expect((await register(existing)).status).toBe(202);
    const admin = new pg.Client({ connectionString: database.migrationUrl });
    await admin.connect();
    try {
      await admin.query(
        "REVOKE INSERT ON app.email_jobs FROM task_app_runtime",
      );
      for (const email of [existing, address()]) {
        const result = await call("requestReset", { email }, undefined, {
          "x-task-client-ip": "192.0.2.155",
        });
        expect(result.status).toBe(503);
        expect((await result.json()).error.code).toBe("MAIL_UNAVAILABLE");
      }
    } finally {
      await admin.query("GRANT INSERT ON app.email_jobs TO task_app_runtime");
      await admin.end();
    }
    expect(
      (
        await database.pool.query(
          "SELECT id FROM app.password_reset_tokens WHERE user_id = (SELECT id FROM app.users WHERE email=$1)",
          [existing],
        )
      ).rowCount,
    ).toBe(0);
  });

  it("rejects an expired token and cancels other outstanding reset links after a successful reset", async () => {
    const email = address();
    expect((await register(email, "vi")).status).toBe(202);
    const request = () => call("requestReset", { email });
    const submit = (token: string) =>
      call("confirmReset", {
        token,
        password: "Replacement password for recovery",
      });
    expect((await request()).status).toBe(202);
    const expired = await capturedReset(email);
    await database.pool.query(
      "UPDATE app.password_reset_tokens SET expires_at = clock_timestamp() WHERE token_hash = $1",
      [tokenHash(expired)],
    );
    const response = await submit(expired);
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({
      error: { code: "RESET_LINK_INVALID" },
    });

    expect((await request()).status).toBe(202);
    const usable = await capturedReset(email);
    expect((await request()).status).toBe(202);
    expect((await submit(usable)).status).toBe(204);
    const { rows } = await database.pool.query(
      `SELECT state, encrypted_payload FROM app.email_jobs JOIN app.users ON users.id = email_jobs.user_id
       WHERE users.email = $1 AND kind = 'password_reset' AND state = 'cancelled'`,
      [email],
    );
    expect(rows).toEqual([{ state: "cancelled", encrypted_payload: null }]);
  });

  it("retries only confirmed temporary failures, stops on the third attempt, and purges expired jobs", async () => {
    const email = address();
    const expired = address();
    await dispatch(new FakeMail());
    expect((await register(email)).status).toBe(202);
    expect((await register(expired)).status).toBe(202);
    const { id } = await singleJob(email);
    await database.pool.query(
      "UPDATE app.email_jobs SET expires_at = clock_timestamp() WHERE id = $1",
      [(await singleJob(expired)).id],
    );
    const mail = new FakeMail();
    mail.result = { state: "retryable" };
    for (const attempt of [1, 2, 3]) {
      expect(await dispatch(mail)).toBe(1);
      const row = await singleJob(email);
      expect(row.attempts).toBe(attempt);
      if (attempt < 3) {
        expect(row.state).toBe("pending");
        expect(row.encrypted_payload).toBeInstanceOf(Buffer);
        expect(await dispatch(mail)).toBe(0);
        await database.pool.query(
          "UPDATE app.email_jobs SET next_attempt_at = clock_timestamp() WHERE id = $1",
          [id],
        );
      } else {
        expect(row.state).toBe("failed");
        expect(row.encrypted_payload).toBeNull();
      }
    }
    expect(mail.sent.map(({ idempotencyKey }) => idempotencyKey)).toEqual([
      id,
      id,
      id,
    ]);
    expect(await singleJob(expired)).toMatchObject({
      state: "expired",
      encrypted_payload: null,
      attempts: 0,
    });
  });

  it("claims mail once across dispatchers and keeps a lost lease ambiguous even after a late reply", async () => {
    const email = address();
    expect((await register(email)).status).toBe(202);
    const started = Promise.withResolvers<void>();
    const reply = Promise.withResolvers<void>();
    const first = dispatch({
      async send() {
        started.resolve();
        await reply.promise;
        return { state: "accepted" };
      },
    });
    const other = new FakeMail();
    try {
      await started.promise;
      expect(await dispatch(other)).toBe(0);
      const { id } = await singleJob(email);
      await database.pool.query(
        "UPDATE app.email_jobs SET lease_until = clock_timestamp() WHERE id = $1",
        [id],
      );
      expect(await dispatch(other)).toBe(0);
    } finally {
      reply.resolve();
      await first;
    }
    expect(other.sent).toEqual([]);
    expect(await singleJob(email)).toMatchObject({
      state: "unknown",
      encrypted_payload: null,
      attempts: 1,
    });
  });
});
