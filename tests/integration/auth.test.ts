import { randomBytes, randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as passwords from "../../src/server/auth/password.ts";
import { ApiError } from "../../src/server/api/errors.ts";
import { createAuthHandlers } from "../../src/server/auth/handlers.ts";
import {
  keyedToken,
  randomToken,
  tokenHash,
} from "../../src/server/auth/tokens.ts";
import { createDisposableDatabase } from "../support/disposable-database.mjs";

const origin = "https://tasks.example.test";
const config = {
  origin,
  secret: "test-auth-secret-longer-than-thirty-two-bytes",
  secure: true,
  ipHeader: "x-task-client-ip",
};
const password = "A different strong phrase 🌿";
const mailKey = randomBytes(32);
const address = () => `${randomUUID()}@example.test`;
const registration = (email: string) => ({
  email,
  password,
  display_name: "Casey Nguyễn",
  locale: "en",
  timezone: "Asia/Ho_Chi_Minh",
});
const cookie = (name: string, value: string) => `${name}=${value}`;

describe("M04 accounts against PostgreSQL", () => {
  let database: Awaited<ReturnType<typeof createDisposableDatabase>>;
  const routes = createAuthHandlers(
    async () => database.pool,
    () => config,
    () => mailKey,
  );

  beforeAll(async () => {
    database = await createDisposableDatabase(process.env);
  });
  afterAll(async () => {
    await database?.dispose();
  });

  function call(
    route: keyof typeof routes,
    options: {
      body?: unknown;
      method?: string;
      headers?: Record<string, string>;
    } = {},
  ) {
    return routes[route](
      new NextRequest(`${origin}/api/v1`, {
        method:
          options.method ??
          (["me", "csrf"].includes(route)
            ? "GET"
            : route === "patchMe"
              ? "PATCH"
              : "POST"),
        headers: {
          origin,
          "x-task-client-ip": "192.0.2.17",
          ...(options.body === undefined
            ? {}
            : { "content-type": "application/json" }),
          ...options.headers,
        },
        body: options.body === undefined ? null : JSON.stringify(options.body),
      }),
    );
  }

  async function bootstrap(session?: string) {
    const response = await call("csrf", {
      headers: session ? { cookie: session } : {},
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const csrf = (await response.json()).csrf_token as string;
    return {
      cookie: session ?? cookie("__Host-task_csrf", csrf),
      "x-csrf-token": csrf,
    };
  }

  async function register(email: string) {
    const response = await call("register", {
      headers: await bootstrap(),
      body: registration(email),
    });
    expect(response.status).toBe(202);
    return response;
  }

  async function login(email: string, previous?: string) {
    const response = await call("login", {
      headers: await bootstrap(previous),
      body: { email, password },
    });
    expect(response.status).toBe(200);
    const first = response.headers
      .getSetCookie()
      .find((value) => value.startsWith("__Host-task_session="));
    expect(first).toContain(
      "; Path=/; Max-Age=604800; HttpOnly; SameSite=Lax; Secure",
    );
    expect(first).not.toContain("Domain");
    const session = first!.split(";")[0];
    const token = session.slice("__Host-task_session=".length);
    const { user, csrf_token } = await response.json();
    return { session, token, user, csrf: csrf_token };
  }

  it("rejects anonymous access, foreign Origin and CSRF failures on each mutation", async () => {
    const headers = await bootstrap();
    expect(
      (
        await call("csrf", {
          headers: { origin: "https://foreign.example.test" },
        })
      ).status,
    ).toBe(403);
    expect(
      (await call("csrf", { headers: { "sec-fetch-site": "same-site" } }))
        .status,
    ).toBe(403);
    expect((await call("me")).status).toBe(401);
    expect((await call("logout", { headers })).status).toBe(401);
    expect(
      (await call("patchMe", { headers, body: { locale: "en" } })).status,
    ).toBe(401);
    for (const route of ["register", "login", "logout", "patchMe"] as const) {
      for (const supplied of ["null", "", `${origin}.foreign.example.test`]) {
        expect(
          (await call(route, { headers: { ...headers, origin: supplied } }))
            .status,
        ).toBe(403);
      }
    }
    for (const route of ["register", "login"] as const) {
      expect(
        (
          await call(route, {
            headers: { ...headers, "x-csrf-token": "wrong" },
          })
        ).status,
      ).toBe(403);
      const fake = `${"A".repeat(43)}.9999999999.${"B".repeat(43)}`;
      expect(
        (
          await call(route, {
            headers: {
              cookie: cookie("__Host-task_csrf", fake),
              "x-csrf-token": fake,
            },
          })
        ).status,
      ).toBe(403);
      const expired = `${randomToken()}.${Math.floor(Date.now() / 1000) - 1}`;
      const expiredCsrf = `${expired}.${keyedToken(config.secret, "anonymous-csrf", expired)}`;
      expect(
        (
          await call(route, {
            headers: {
              cookie: cookie("__Host-task_csrf", expiredCsrf),
              "x-csrf-token": expiredCsrf,
            },
          })
        ).status,
      ).toBe(403);
      expect((await call(route, { headers })).status).toBe(415);
      expect(
        (await call(route, { headers, body: { password: "x".repeat(65_536) } }))
          .status,
      ).toBe(413);
    }
  });

  it("creates exactly one account, Inbox and default preferences during duplicate registration", async () => {
    const email = address();
    const headers = await bootstrap();
    const sessionsBefore = (
      await database.pool.query(
        "SELECT count(*)::int AS count FROM app.auth_sessions",
      )
    ).rows[0].count;
    const responses = await Promise.all(
      [email, ` ${email.toUpperCase()} `].map((duplicate) =>
        call("register", { headers, body: registration(duplicate) }),
      ),
    );
    for (const response of responses) {
      expect(response.status).toBe(202);
      expect(await response.json()).toEqual({ message_key: "auth.checkEmail" });
      expect(response.headers.getSetCookie()).toEqual([]);
    }
    const { rows } = await database.pool.query(
      `SELECT users.email, users.password_hash, lists.name,
      preferences.daily_summary_enabled, preferences.daily_summary_local_time::text AS summary_time
      FROM app.users JOIN app.task_lists lists ON lists.user_id = users.id AND lists.is_system
      JOIN app.notification_preferences preferences ON preferences.user_id = users.id WHERE users.email = $1`,
      [email],
    );
    expect(rows).toEqual([
      {
        email,
        name: "Inbox",
        daily_summary_enabled: true,
        summary_time: "06:00:00",
        password_hash: expect.stringMatching(/^\$argon2id\$v=19\$/),
      },
    ]);
    expect(
      (
        await database.pool.query(
          "SELECT count(*)::int AS count FROM app.auth_sessions",
        )
      ).rows[0].count,
    ).toBe(sessionsBefore);
  });

  it("returns equivalent invalid credentials responses for wrong passwords and unknown users", async () => {
    const email = address();
    await register(email);
    const headers = await bootstrap();
    const failures = await Promise.all(
      [email, address()].map((value) =>
        call("login", {
          headers,
          body: { email: value, password: "wrong" },
        }),
      ),
    );
    const errors = [];
    for (const response of failures) {
      expect(response.status).toBe(401);
      expect(response.headers.getSetCookie()).toEqual([]);
      const result = await response.json();
      expect(response.headers.get("x-request-id")).toBe(result.request_id);
      errors.push(result.error);
    }
    expect(errors[0]).toEqual(errors[1]);
    expect(errors[0].code).toBe("INVALID_CREDENTIALS");
  });

  it("rotates and revokes sessions and stores only hashes", async () => {
    const email = address();
    await register(email);
    const first = await login(email);
    expect((await bootstrap(first.session))["x-csrf-token"]).toBe(first.csrf);
    const second = await login(email, first.session);
    expect(second.token).not.toBe(first.token);
    expect(second.csrf).not.toBe(first.csrf);
    const rotatedKey = createAuthHandlers(
      async () => database.pool,
      () => ({ ...config, secret: "new-shared-auth-secret-for-this-test" }),
    );
    expect(
      (
        await rotatedKey.me(
          new NextRequest(`${origin}/api/v1/me`, {
            headers: { cookie: second.session },
          }),
        )
      ).status,
    ).toBe(401);
    expect(
      (await call("me", { headers: { cookie: first.session } })).status,
    ).toBe(401);
    const {
      rows: [stored],
    } = await database.pool.query(
      "SELECT token_hash, csrf_hash FROM app.auth_sessions WHERE token_hash = $1",
      [tokenHash(second.token)],
    );
    expect(stored).toEqual({
      token_hash: tokenHash(second.token),
      csrf_hash: tokenHash(second.csrf),
    });
    const oldCsrf = { cookie: second.session, "x-csrf-token": first.csrf };
    expect((await call("logout", { headers: oldCsrf })).status).toBe(403);
    expect(
      (await call("patchMe", { headers: oldCsrf, body: { locale: "vi" } }))
        .status,
    ).toBe(403);
    const headers = await bootstrap(second.session);
    expect((await call("logout", { headers, body: {} })).status).toBe(400);
    const response = await call("logout", { headers });
    expect(response.status).toBe(204);
    expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
    expect(
      (await call("me", { headers: { cookie: second.session } })).status,
    ).toBe(401);
    expect(
      (
        await call("logout", {
          headers: { cookie: second.session, "x-csrf-token": second.csrf },
        })
      ).status,
    ).toBe(401);
  });

  it("refreshes idle activity and rejects idle and absolute expiry independently", async () => {
    const email = address();
    await register(email);
    const save = (sql: string, token: string) =>
      database.pool.query(
        `UPDATE app.auth_sessions SET ${sql} WHERE token_hash = $1`,
        [tokenHash(token)],
      );
    const recent = await login(email);
    await save(
      "created_at = now() - interval '2 days', last_seen_at = now() - interval '23 hours'",
      recent.token,
    );
    expect(
      (await call("me", { headers: { cookie: recent.session } })).status,
    ).toBe(200);
    const {
      rows: [row],
    } = await database.pool.query(
      "SELECT last_seen_at > now() - interval '1 minute' AS recent FROM app.auth_sessions WHERE token_hash = $1",
      [tokenHash(recent.token)],
    );
    expect(row.recent).toBe(true);
    await save("last_seen_at = now() - interval '25 hours'", recent.token);
    expect(
      (await call("me", { headers: { cookie: recent.session } })).status,
    ).toBe(401);
    const absolute = await login(email);
    await save(
      "created_at = now() - interval '8 days', expires_at = now() - interval '1 hour'",
      absolute.token,
    );
    expect(
      (await call("me", { headers: { cookie: absolute.session } })).status,
    ).toBe(401);
  });

  it("version-checks preferences and derives the update target from the session", async () => {
    const firstEmail = address();
    const secondEmail = address();
    await register(firstEmail);
    await register(secondEmail);
    const first = await login(firstEmail);
    const second = await login(secondEmail);
    const csrfHeaders = await bootstrap(first.session);
    expect(
      (await call("patchMe", { headers: csrfHeaders, body: { locale: "vi" } }))
        .status,
    ).toBe(428);
    const headers = { ...csrfHeaders, "if-match": '"1"' };
    for (const body of [
      { id: second.user.id, locale: "vi" },
      { timezone: "+07:00" },
      {},
    ]) {
      expect((await call("patchMe", { headers, body })).status).toBe(422);
    }
    const patch = {
      display_name: "Đổi tên",
      locale: "vi",
      timezone: "Europe/Paris",
    };
    const changed = await call("patchMe", { headers, body: patch });
    expect(changed.status).toBe(200);
    expect(changed.headers.get("etag")).toBe('"2"');
    expect(await changed.json()).toEqual({
      ...first.user,
      ...patch,
      version: 2,
    });
    expect((await call("patchMe", { headers, body: patch })).status).toBe(409);
    const other = await call("me", { headers: { cookie: second.session } });
    expect(await other.json()).toEqual(second.user);
    expect((await login(firstEmail)).user).toEqual({
      ...first.user,
      ...patch,
      version: 2,
    });
  });

  it("refunds both login buckets when the verifier is full", async () => {
    const email = address();
    const ip = "192.0.2.154";
    const headers = { ...(await bootstrap()), "x-task-client-ip": ip };
    const attempt = () => call("login", { headers, body: { email, password } });
    const buckets = [
      tokenHash(keyedToken(config.secret, "limit:login:account", email)),
      tokenHash(keyedToken(config.secret, "limit:login:ip", ip)),
    ];
    const counts = async () =>
      (
        await database.pool.query(
          "SELECT bucket_hash, sum(attempt_count)::int AS count FROM app.auth_rate_limit_buckets WHERE bucket_hash = ANY($1) GROUP BY bucket_hash ORDER BY bucket_hash",
          [buckets],
        )
      ).rows.map((row) => row.count);
    expect((await attempt()).status).toBe(401);
    expect(await counts()).toEqual([1, 1]);
    const verify = vi
      .spyOn(passwords, "verifyPassword")
      .mockRejectedValueOnce(new ApiError("RATE_LIMITED", {}, 1));
    try {
      const response = await attempt();
      expect(response.status).toBe(429);
      expect(response.headers.get("retry-after")).toBe("1");
      expect(await counts()).toEqual([1, 1]);
    } finally {
      verify.mockRestore();
    }
    expect((await attempt()).status).toBe(401);
    expect(await counts()).toEqual([2, 2]);
  });

  it("shares scoped throttle counters across handler instances and returns Retry-After", async () => {
    const email = address();
    const headers = await bootstrap();
    for (let count = 0; count < 5; count++) {
      expect(
        (await call("register", { headers, body: registration(email) })).status,
      ).toBe(202);
    }
    const freshInstance = createAuthHandlers(
      async () => database.pool,
      () => config,
    );
    const response = await freshInstance.register(
      new NextRequest(`${origin}/api/v1`, {
        method: "POST",
        headers: {
          ...headers,
          origin,
          "x-task-client-ip": "192.0.2.250",
          "content-type": "application/json",
        },
        body: JSON.stringify(registration(email.toUpperCase())),
      }),
    );
    expect(response.status).toBe(429);
    expect(Number(response.headers.get("retry-after"))).toBeGreaterThan(0);
    for (let count = 0; count < 10; count++) {
      expect(
        (
          await call("login", {
            headers,
            body: { email, password: "A different wrong phrase" },
          })
        ).status,
      ).toBe(401);
    }
    expect(
      (await call("login", { headers, body: { email, password } })).status,
    ).toBe(429);
    const { rows } = await database.pool.query(
      "SELECT bucket_hash FROM app.auth_rate_limit_buckets",
    );
    expect(rows.every((row) => /^[0-9a-f]{64}$/.test(row.bucket_hash))).toBe(
      true,
    );
  });

  it("enforces the registration IP limit across distinct addresses", async () => {
    const csrf = await bootstrap();
    const registerFrom = (ip: string) =>
      call("register", {
        headers: { ...csrf, "x-task-client-ip": ip },
        body: registration(address()),
      });
    for (let count = 0; count < 20; count++) {
      expect(
        (
          await registerFrom(
            count % 2 === 0
              ? "2001:db8::2"
              : "2001:0db8:0000:0000:0000:0000:0000:0002",
          )
        ).status,
      ).toBe(202);
    }
    expect((await registerFrom("2001:db8::2")).status).toBe(429);
    expect((await registerFrom("2001:db8::2, 192.0.2.15")).status).toBe(403);
    expect((await registerFrom("2001:db8::3")).status).toBe(202);
  });
});
