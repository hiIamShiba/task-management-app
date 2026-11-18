import "server-only";

export const loopbackHosts = ["localhost", "127.0.0.1", "[::1]"];

export type AuthConfig = {
  origin: string;
  secret: string;
  secure: boolean;
  ipHeader?: string;
};

export function readAuthConfig(source = process.env): AuthConfig {
  const origin = source.APP_ORIGIN ?? "http://localhost:3000";
  const secret = source.AUTH_SECRET;
  const ipHeader = source.AUTH_CLIENT_IP_HEADER?.toLowerCase() || undefined;
  const url = URL.parse(origin);
  const secure = url?.protocol === "https:";
  const local =
    url?.protocol === "http:" && loopbackHosts.includes(url.hostname);
  if (
    !url ||
    url.origin !== origin ||
    !secret ||
    Buffer.byteLength(secret) < 32 ||
    (!secure && !local) ||
    (source.NODE_ENV === "production" && !source.APP_ORIGIN) ||
    (source.NODE_ENV === "production" &&
      !secure &&
      source.TASK_APP_LOCAL !== "1") ||
    (secure && !ipHeader) ||
    (ipHeader !== undefined &&
      (!/^[a-z0-9-]+$/.test(ipHeader) ||
        ["forwarded", "x-forwarded-for"].includes(ipHeader)))
  ) {
    throw new Error("Invalid authentication environment; see .env.example");
  }
  return { origin, secret, secure, ipHeader };
}
