import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getPool } from "../db/pool.ts";
import { loadSession } from "./accounts.ts";
import { readAuthConfig } from "./config.ts";
import { sessionCookie } from "./cookies.ts";
import { isSessionToken } from "./tokens.ts";

const appPath =
  /^\/app(?:\/(?:inbox|today|upcoming|completed|overdue|dashboard|notifications|settings(?:\/(?:profile|language|notifications))?|(?:tasks|lists|notifications)\/[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}))?$/;

export function safeReturnPath(value: unknown): string {
  return typeof value === "string" &&
    value.trim() === value &&
    appPath.test(value)
    ? value
    : "/app/inbox";
}

export const getPageSession = cache(async () => {
  const jar = await cookies();
  if (
    ![true, false].some((secure) =>
      isSessionToken(jar.get(sessionCookie(secure))?.value),
    )
  )
    return null;
  const { secret, secure } = readAuthConfig();
  const token = jar.get(sessionCookie(secure))?.value;
  return isSessionToken(token)
    ? loadSession(await getPool(), token, secret, true)
    : null;
});

export async function requirePageSession(path: string) {
  const session = await getPageSession();
  if (!session) {
    const jar = await cookies();
    const expired = [true, false].some((secure) =>
      jar.has(sessionCookie(secure)),
    );
    redirect(
      `/login?returnTo=${encodeURIComponent(safeReturnPath(path))}${expired ? "&expired=1" : ""}`,
    );
  }
  return session;
}
