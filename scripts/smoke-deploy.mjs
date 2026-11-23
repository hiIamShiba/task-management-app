import assert from "node:assert/strict";

const rawOrigin = process.argv[2] || process.env.APP_ORIGIN;
if (!rawOrigin) {
  console.error("Usage: node scripts/smoke-deploy.mjs <APP_ORIGIN>");
  process.exit(1);
}

const origin = new URL(rawOrigin);
const isHttps = origin.protocol === "https:";
const results = [];

async function check(name, fn) {
  const started = performance.now();
  await fn();
  results.push({
    check: name,
    ok: true,
    ms: Math.round(performance.now() - started),
  });
}

await check("liveness /api/health", async () => {
  const res = await fetch(new URL("/api/health", origin));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");
  const body = await res.json();
  assert.equal(body.status, "ok");
});

await check("readiness /api/ready", async () => {
  const res = await fetch(new URL("/api/ready", origin));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");
  const body = await res.json();
  assert.equal(body.status, "ready");
  assert.equal(body.database, "ok");
});

await check("csrf bootstrap and cookie attributes", async () => {
  const res = await fetch(new URL("/api/v1/auth/csrf", origin));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");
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
  const res = await fetch(new URL("/api/v1/me", origin));
  assert.equal(res.status, 401);
  assert.equal(res.headers.get("cache-control"), "no-store");
});

await check("protected route redirect /app/today", async () => {
  const res = await fetch(new URL("/app/today", origin), {
    redirect: "manual",
  });
  if ([302, 303, 307, 308].includes(res.status)) {
    const location = res.headers.get("location") ?? "";
    assert(
      location.includes("/login"),
      `Expected /login redirect, got ${location}`,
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
  const res = await fetch(new URL("/push-worker.js", origin));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert((res.headers.get("cache-control") ?? "").includes("no-store"));
});

console.log(
  JSON.stringify(
    { origin: origin.origin, https: isHttps, checks: results },
    null,
    2,
  ),
);
