const hopHeaders = [
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "proxy-connection",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
];

const internalHeaders = ["cf-", "x-invoke-", "x-middleware-", "x-nextjs-"];
const forwardedHeaders = [
  "host",
  "forwarded",
  "x-real-ip",
  "x-task-client-ip",
  "x-original-host",
  "x-original-url",
  "x-rewrite-url",
  "x-vercel-id",
  "x-vercel-protection-bypass",
  "x-matched-path",
  "x-now-route-matches",
  "x-next-resume-state-length",
  "next-resume",
];

const cacheHeaders = [
  "cdn-cache-control",
  "cloudflare-cdn-cache-control",
  "expires",
  "surrogate-control",
];

function isAccessCookie(cookie) {
  return /^cf_(authorization|binding|appsession)\s*=/i.test(cookie.trim());
}

function httpsOrigin(value) {
  const url = URL.parse(value);
  return url?.protocol === "https:" &&
    `${url.origin}/` === url.href &&
    !url.port
    ? url.origin
    : null;
}

function removeHopHeaders(headers) {
  for (const name of headers.get("connection")?.split(",") ?? []) {
    if (name.trim()) headers.delete(name.trim());
  }
  for (const name of hopHeaders) headers.delete(name);
}

function failure(status, message) {
  return new Response(message, {
    status,
    headers: { "cache-control": "private, no-store" },
  });
}

function originRequest(request, url, publicOrigin, env, ip) {
  const headers = new Headers(request.headers);
  removeHopHeaders(headers);
  for (const name of [...headers.keys()]) {
    if (
      forwardedHeaders.includes(name) ||
      name.startsWith("x-forwarded-") ||
      internalHeaders.some((prefix) => name.startsWith(prefix))
    ) {
      headers.delete(name);
    }
  }
  const cookies = headers
    .get("cookie")
    ?.split(";")
    .filter((cookie) => !isAccessCookie(cookie))
    .join(";")
    .trim();
  if (cookies) headers.set("cookie", cookies);
  else headers.delete("cookie");

  headers.set("x-forwarded-host", new URL(publicOrigin).host);
  headers.set("x-forwarded-proto", "https");
  headers.set("x-forwarded-port", "443");
  headers.set("x-forwarded-for", ip);
  headers.set("x-task-client-ip", ip);
  headers.set("cf-access-client-id", env.CF_ACCESS_CLIENT_ID);
  headers.set("cf-access-client-secret", env.CF_ACCESS_CLIENT_SECRET);
  return new Request(url, {
    method: request.method,
    body: request.body,
    headers,
    redirect: "manual",
    duplex: "half",
  });
}

function publicResponse(upstream, url, publicOrigin) {
  const headers = new Headers(upstream.headers);
  removeHopHeaders(headers);
  for (const name of cacheHeaders) headers.delete(name);
  for (const name of [...headers.keys()]) {
    if (name.startsWith("cf-access-")) headers.delete(name);
  }
  const cookies = headers.getSetCookie();
  headers.delete("set-cookie");
  for (const cookie of cookies) {
    if (!isAccessCookie(cookie)) headers.append("set-cookie", cookie);
  }
  headers.set("cache-control", "private, no-store");

  const location = headers.get("location");
  if (location !== null) {
    const destination = URL.parse(location, url);
    if (
      !destination ||
      destination.username ||
      destination.password ||
      ![url.origin, publicOrigin].includes(destination.origin)
    ) {
      return failure(502, "Unexpected origin redirect");
    }
    headers.set(
      "location",
      `${publicOrigin}${destination.pathname}${destination.search}${destination.hash}`,
    );
  }
  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers,
    encodeBody: "manual",
  });
}

const pages = {
  async fetch(request, env) {
    const publicOrigin = httpsOrigin(env.PUBLIC_ORIGIN);
    if (!publicOrigin) return failure(503, "Pages origin is unconfigured");
    const publicUrl = new URL(request.url);
    if (publicUrl.origin !== publicOrigin)
      return failure(421, "Use the configured public hostname");

    if (
      (request.method === "GET" || request.method === "HEAD") &&
      publicUrl.pathname.startsWith("/_next/static/")
    ) {
      const headers = new Headers();
      for (const name of ["accept-encoding", "if-none-match", "range"]) {
        const value = request.headers.get(name);
        if (value !== null) headers.set(name, value);
      }
      const asset = await env.ASSETS.fetch(
        new Request(publicUrl, { method: request.method, headers }),
      );
      if (asset.status !== 404) return asset;
      // The origin may already be serving the next build during a rollout.
      await asset.body?.cancel();
    }

    const privateOrigin = httpsOrigin(env.ORIGIN_URL);
    if (
      !privateOrigin ||
      privateOrigin === publicOrigin ||
      !env.CF_ACCESS_CLIENT_ID ||
      !env.CF_ACCESS_CLIENT_SECRET
    ) {
      return failure(503, "Private origin is unconfigured");
    }
    const ip = request.headers.get("cf-connecting-ip");
    if (!ip || !/^[0-9a-f:.]+$/i.test(ip))
      return failure(403, "Client address is unavailable");

    const url = new URL(privateOrigin);
    url.pathname = publicUrl.pathname;
    url.search = publicUrl.search;
    try {
      const upstream = await fetch(
        originRequest(request, url, publicOrigin, env, ip),
        { cache: "no-store" },
      );
      return publicResponse(upstream, url, publicOrigin);
    } catch {
      return failure(502, "Private origin is unavailable");
    }
  },
};

export default pages;
