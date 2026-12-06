import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../../deploy/pages/_worker.js";

const publicOrigin = "https://tasks.example.test";
const privateOrigin = "https://origin.example.test";

function setup() {
  const env = {
    PUBLIC_ORIGIN: publicOrigin,
    ORIGIN_URL: privateOrigin,
    CF_ACCESS_CLIENT_ID: "service-id",
    CF_ACCESS_CLIENT_SECRET: "service-secret",
    ASSETS: {
      fetch: vi.fn<(request: Request) => Promise<Response>>(async () => {
        return new Response("asset");
      }),
    },
  };
  const upstream = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", upstream);
  return { env, upstream };
}

function request(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set("cf-connecting-ip", "192.0.2.10");
  return new Request(`${publicOrigin}${path}`, { ...init, headers });
}

describe("Cloudflare Pages proxy", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("serves immutable static assets without forwarding credentials", async () => {
    const { env, upstream } = setup();
    const incoming = request("/_next/static/chunks/asset.js", {
      method: "HEAD",
      headers: { cookie: "session=private", "if-none-match": '"asset"' },
    });
    expect((await worker.fetch(incoming, env)).status).toBe(200);
    const [[asset]] = env.ASSETS.fetch.mock.calls;
    expect(asset.method).toBe("HEAD");
    expect(asset.headers.get("if-none-match")).toBe('"asset"');
    expect(asset.headers.has("cookie")).toBe(false);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("fetches missing rollout assets from the authenticated origin", async () => {
    const { env, upstream } = setup();
    env.ASSETS.fetch.mockResolvedValue(
      new Response("missing", { status: 404 }),
    );
    upstream.mockResolvedValue(new Response("new build asset"));

    const response = await worker.fetch(
      request("/_next/static/chunks/new-build.js?dpl=next"),
      env,
    );

    expect(await response.text()).toBe("new build asset");
    const [[input]] = upstream.mock.calls;
    const forwarded = input as Request;
    expect(forwarded.url).toBe(
      `${privateOrigin}/_next/static/chunks/new-build.js?dpl=next`,
    );
    expect(forwarded.headers.get("cf-access-client-secret")).toBe(
      "service-secret",
    );
  });

  it("proxies Server Actions with the original body and canonical forwarding headers", async () => {
    const { env, upstream } = setup();
    upstream.mockResolvedValue(new Response("streamed", { status: 200 }));
    const response = await worker.fetch(
      request("/app/inbox?_rsc=123", {
        method: "POST",
        headers: {
          "cf-access-client-id": "supplied-id",
          "cf-access-client-secret": "supplied-secret",
          "cf-access-jwt-assertion": "supplied-token",
          "content-type": "text/plain",
          cookie: "task_session=app-session; CF_Authorization=access-cookie",
          forwarded: "for=198.51.100.1",
          "next-action": "action-id",
          origin: publicOrigin,
          "x-forwarded-host": "spoofed.example.test",
          "x-middleware-subrequest": "untrusted",
          "x-task-client-ip": "198.51.100.1",
        },
        body: "action body",
      }),
      env,
    );
    expect(await response.text()).toBe("streamed");
    expect(response.headers.get("cache-control")).toBe("private, no-store");

    const [[input, options]] = upstream.mock.calls;
    expect(input).toBeInstanceOf(Request);
    const forwarded = input as Request;
    expect(forwarded.url).toBe(`${privateOrigin}/app/inbox?_rsc=123`);
    expect(forwarded.redirect).toBe("manual");
    expect(options?.cache).toBe("no-store");
    expect(await forwarded.text()).toBe("action body");
    expect(Object.fromEntries(forwarded.headers)).toMatchObject({
      cookie: "task_session=app-session",
      origin: publicOrigin,
      "next-action": "action-id",
      "x-forwarded-for": "192.0.2.10",
      "x-forwarded-host": "tasks.example.test",
      "x-forwarded-proto": "https",
      "x-task-client-ip": "192.0.2.10",
      "cf-access-client-id": "service-id",
      "cf-access-client-secret": "service-secret",
    });
    for (const name of [
      "cf-access-jwt-assertion",
      "cf-connecting-ip",
      "forwarded",
      "x-middleware-subrequest",
    ]) {
      expect(forwarded.headers.has(name)).toBe(false);
    }
  });

  it("rewrites origin redirects and forwards each app cookie independently", async () => {
    const { env, upstream } = setup();
    const headers = new Headers({
      "cdn-cache-control": "public, max-age=300",
      location: `${privateOrigin}/login?returnTo=%2Fapp#form`,
    });
    const cookies = [
      "task_session=; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/",
      "task_locale=en; Path=/",
    ];
    for (const cookie of [...cookies, "CF_Authorization=access-cookie"])
      headers.append("set-cookie", cookie);
    upstream.mockResolvedValue(new Response(null, { status: 303, headers }));
    const response = await worker.fetch(request("/app/inbox"), env);
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(
      `${publicOrigin}/login?returnTo=%2Fapp#form`,
    );
    expect(response.headers.getSetCookie()).toEqual(cookies);
    expect(response.headers.has("cdn-cache-control")).toBe(false);
  });

  it("keeps the push service worker on the origin and refuses external redirects", async () => {
    const { env, upstream } = setup();
    upstream.mockResolvedValue(
      Response.redirect("https://other.example.test/login"),
    );
    const response = await worker.fetch(request("/push-worker.js"), env);
    expect(response.status).toBe(502);
    expect(response.headers.has("location")).toBe(false);
    expect(env.ASSETS.fetch).not.toHaveBeenCalled();
    expect(upstream).toHaveBeenCalledOnce();
  });

  it("fails closed without the canonical host, a trusted IP or origin credentials", async () => {
    const { env, upstream } = setup();
    expect(
      (await worker.fetch(new Request("https://preview.pages.dev/"), env))
        .status,
    ).toBe(421);
    expect((await worker.fetch(new Request(publicOrigin), env)).status).toBe(
      403,
    );
    expect(
      (
        await worker.fetch(request("/"), {
          ...env,
          CF_ACCESS_CLIENT_SECRET: "",
        })
      ).status,
    ).toBe(503);
    expect(upstream).not.toHaveBeenCalled();
  });
});
