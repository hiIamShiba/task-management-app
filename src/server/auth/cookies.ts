import "server-only";
import { localeCookie } from "../../messages/locale.ts";
import type { AuthConfig } from "./config.ts";

export const sessionCookie = (secure: boolean) =>
  secure ? "__Host-task_session" : "task_session_dev";
export const csrfCookie = (secure: boolean) =>
  secure ? "__Host-task_csrf" : "task_csrf_dev";

// The names are fixed and values are server-generated tokens or allowlisted locales.
export function setAuthCookie(
  response: Response,
  config: AuthConfig,
  name: "session" | "csrf" | "locale",
  value: string,
  maxAge: number,
): void {
  const cookies = {
    session: sessionCookie(config.secure),
    csrf: csrfCookie(config.secure),
    locale: localeCookie,
  };
  response.headers.append(
    "Set-Cookie",
    `${cookies[name]}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${config.secure ? "; Secure" : ""}`,
  );
}
