import assert from "node:assert/strict";

const args = process.argv.slice(2);
const authenticated = args.includes("--authenticated");
const cleanupOnly = args.includes("--cleanup-expired");
const rawOrigin =
  args.find((arg) => !arg.startsWith("--")) || process.env.APP_ORIGIN;
const smokeFetch = (url, options) =>
  fetch(url, {
    ...options,
    redirect: "manual",
    signal: AbortSignal.timeout(15_000),
  });

function requireNoStore(response) {
  const directives = (response.headers.get("cache-control") ?? "")
    .toLowerCase()
    .split(",")
    .map((directive) => directive.trim());
  assert(directives.includes("no-store"), "Expected no-store");
  assert(
    directives.every((directive) => !/^(?:public|s-maxage)\b/.test(directive)),
    "Unexpected shared-cache directive",
  );
}

if (cleanupOnly) {
  try {
    const { cleanupExpiredVerificationAccounts, verificationPool } =
      await import("./verification-account.ts");
    const db = verificationPool();
    try {
      await cleanupExpiredVerificationAccounts(db);
    } finally {
      await db.end();
    }
    console.log(JSON.stringify({ cleanup: "verified" }));
  } catch {
    console.error("Expired verification account cleanup failed");
    process.exitCode = 1;
  }
} else {
  await smoke();
}

async function smoke() {
  if (!rawOrigin) {
    console.error("Usage: node scripts/smoke-deploy.mjs <APP_ORIGIN>");
    process.exit(1);
  }

  const origin = URL.parse(rawOrigin);
  assert(origin, "Expected a valid smoke origin");
  const isHttps = origin.protocol === "https:";
  const results = [];
  if (authenticated) {
    assert(origin.href === `${origin.origin}/`, "Expected a canonical origin");
    assert(
      origin.origin === process.env.APP_ORIGIN,
      "Authenticated smoke requires the configured APP_ORIGIN",
    );
    assert(
      isHttps ||
        (origin.protocol === "http:" &&
          ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname)),
      "Authenticated smoke requires HTTPS or loopback HTTP",
    );
  }

  let activeCheck;
  async function check(name, fn) {
    activeCheck = name;
    const started = performance.now();
    await fn();
    results.push({
      check: name,
      ok: true,
      ms: Math.round(performance.now() - started),
    });
    activeCheck = undefined;
  }

  await check("liveness /api/health", async () => {
    const res = await smokeFetch(new URL("/api/health", origin));
    assert.equal(res.status, 200);
    requireNoStore(res);
    const body = await res.json();
    assert.equal(body.status, "ok");
  });

  await check("readiness /api/ready", async () => {
    const res = await smokeFetch(new URL("/api/ready", origin));
    assert.equal(res.status, 200);
    requireNoStore(res);
    const body = await res.json();
    assert.equal(body.status, "ready");
    assert.equal(body.database, "ok");
  });

  await check("csrf bootstrap and cookie attributes", async () => {
    const res = await smokeFetch(new URL("/api/v1/auth/csrf", origin));
    assert.equal(res.status, 200);
    requireNoStore(res);
    const body = await res.json();
    assert.equal(typeof body.csrf_token, "string");
    assert(body.csrf_token.length >= 32);
    const cookies = res.headers.getSetCookie();
    assert(cookies.length > 0, "Expected CSRF cookie");
    const csrfCookie = cookies.join("; ");
    assert(/HttpOnly/i.test(csrfCookie), "Expected HttpOnly cookie");
    assert(/SameSite=Lax/i.test(csrfCookie), "Expected SameSite=Lax cookie");
    if (isHttps) {
      assert(/Secure/i.test(csrfCookie), "Expected Secure cookie over HTTPS");
    }
  });

  await check("unauthenticated API denial /api/v1/me", async () => {
    const res = await smokeFetch(new URL("/api/v1/me", origin));
    assert.equal(res.status, 401);
    requireNoStore(res);
  });

  await check("protected route redirect /app/today", async () => {
    const res = await smokeFetch(new URL("/app/today", origin));
    if ([302, 303, 307, 308].includes(res.status)) {
      const location = new URL(res.headers.get("location") ?? "", origin);
      assert(
        location.origin === origin.origin && location.pathname === "/login",
      );
    } else {
      assert.equal(res.status, 200, `Unexpected status ${res.status}`);
      const html = await res.text();
      assert(
        html.includes("/login") && html.includes("NEXT_REDIRECT"),
        "Expected Next.js redirect to /login for unauthenticated /app/today",
      );
    }
  });

  await check("service worker headers /push-worker.js", async () => {
    const res = await smokeFetch(new URL("/push-worker.js", origin));
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
    requireNoStore(res);
  });

  if (authenticated) {
    try {
      const { withVerificationAccount } =
        await import("./verification-account.ts");
      await withVerificationAccount(
        process.env.VERIFICATION_MAILBOX ?? "",
        (id, credential) => checkAuthenticated(origin, check, id, credential),
      );
      results.push({ check: "verification account cleanup", ok: true });
    } catch {
      // Database, fetch and assertion errors can contain input or response values.
      console.error(
        JSON.stringify({
          origin: origin.origin,
          checks: results,
          authenticated: "failed",
          failedCheck:
            activeCheck ?? "verification account provisioning or cleanup",
          cleanup:
            "If cleanup was interrupted, rerun --cleanup-expired after the expiry window.",
        }),
      );
      process.exitCode = 1;
      return;
    }
  }

  console.log(
    JSON.stringify(
      {
        origin: origin.origin,
        https: isHttps,
        releaseSha: process.env.GITHUB_SHA,
        checkedAt: new Date().toISOString(),
        checks: results,
      },
      null,
      2,
    ),
  );
}

async function checkAuthenticated(origin, check, ownerId, credential) {
  const auth = "/api/v1/auth";
  const tasks = "/api/v1/tasks";
  const me = "/api/v1/me";
  const secure = origin.protocol === "https:";
  const csrfName = secure ? "__Host-task_csrf" : "task_csrf_dev";
  const sessionName = secure ? "__Host-task_session" : "task_session_dev";
  const title = `Release verification ${ownerId}`;
  const request = (path, status, { method, csrf, cookie, body, etag } = {}) =>
    smokeFetch(new URL(path, origin), {
      method,
      headers: {
        Origin: origin.origin,
        ...(csrf && { "X-CSRF-Token": csrf }),
        ...(cookie && { Cookie: cookie }),
        ...(body && { "Content-Type": "application/json" }),
        ...(etag && { "If-Match": etag }),
      },
      body: body && JSON.stringify(body),
    }).then((response) => {
      assert.equal(response.status, status);
      requireNoStore(response);
      return response;
    });
  const responseCookie = (response, name) => {
    const cookie = response.headers
      .getSetCookie()
      .find((value) => value.startsWith(`${name}=`));
    assert(cookie && cookie.indexOf(";") > name.length + 1);
    assert(/; HttpOnly(?:;|$)/i.test(cookie));
    assert(/; SameSite=Lax(?:;|$)/i.test(cookie));
    if (secure) assert(/; Secure(?:;|$)/i.test(cookie));
    return cookie.split(";", 1)[0];
  };
  const login = async (status) => {
    const bootstrap = await request(`${auth}/csrf`, 200);
    return request(`${auth}/login`, status, {
      method: "POST",
      csrf: (await bootstrap.json()).csrf_token,
      cookie: responseCookie(bootstrap, csrfName),
      body: credential,
    });
  };

  let session;
  await check("verification login and personalized identity", async () => {
    const response = await login(200);
    const { csrf_token: csrf, user } = await response.json();
    assert(csrf && user.id === ownerId);
    session = { csrf, cookie: responseCookie(response, sessionName) };
    assert((await (await request(me, 200, session)).json()).id === ownerId);
  });
  await check("verification credential reuse denied", async () => {
    await login(401);
  });
  await check(
    "authenticated task create, reload, complete and delete",
    async () => {
      const created = await request(tasks, 201, {
        ...session,
        method: "POST",
        body: { title },
      });
      const { id } = await created.json();
      assert(typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id));
      const path = `${tasks}/${id}`;
      const loaded = await request(path, 200, session);
      const { task } = await loaded.json();
      assert(task.id === id && task.title === title && task.status === "todo");
      const etag = loaded.headers.get("etag");
      assert(etag);
      const completed = await request(path, 200, {
        ...session,
        method: "PATCH",
        etag,
        body: { status: "completed" },
      });
      assert((await completed.json()).status === "completed");
      const persisted = await request(path, 200, session);
      assert((await persisted.json()).task.status === "completed");
      const completedEtag = persisted.headers.get("etag");
      assert(completedEtag && completedEtag !== etag);
      await request(path, 204, {
        ...session,
        method: "DELETE",
        etag: completedEtag,
      });
      await request(path, 404, session);
    },
  );
  await check("logout revokes verification session", async () => {
    await request(`${auth}/logout`, 204, { ...session, method: "POST" });
    await request(me, 401, session);
  });
}
