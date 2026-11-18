import "server-only";
import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

export const sessionMaxAge = 7 * 24 * 60 * 60;
export const anonymousMaxAge = 10 * 60;
export const randomToken = () => randomBytes(32).toString("base64url");
export const isSessionToken = (value?: string | null): value is string =>
  Boolean(value && /^[\w-]{43}$/.test(value));
export const tokenHash = (token: string) =>
  createHash("sha256").update(token).digest("hex");
export const keyedToken = (secret: string, namespace: string, value: string) =>
  createHmac("sha256", secret)
    .update(`${namespace}:${value}`)
    .digest("base64url");

export function equalToken(left: string, right: string): boolean {
  return timingSafeEqual(
    Buffer.from(tokenHash(left), "hex"),
    Buffer.from(tokenHash(right), "hex"),
  );
}

export function issueAnonymousCsrf(secret: string): string {
  const payload = `${randomToken()}.${Math.floor(Date.now() / 1000) + anonymousMaxAge}`;
  return `${payload}.${keyedToken(secret, "anonymous-csrf", payload)}`;
}

export function validAnonymousCsrf(
  secret: string,
  value?: string,
): value is string {
  if (!value || !/^[\w-]{43}\.\d{10}\.[\w-]{43}$/.test(value)) return false;
  const [nonce, expiry, signature] = value.split(".");
  return (
    Number(expiry) > Math.floor(Date.now() / 1000) &&
    equalToken(
      signature,
      keyedToken(secret, "anonymous-csrf", `${nonce}.${expiry}`),
    )
  );
}
