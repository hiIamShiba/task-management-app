import "server-only";
import type { NextRequest } from "next/server";
import type { Pool } from "pg";
import { ApiError } from "../api/errors.ts";
import { loadSession } from "./accounts.ts";
import type { AuthConfig } from "./config.ts";
import { sessionCookie } from "./cookies.ts";
import { isSessionToken } from "./tokens.ts";

export function requireOrigin(request: Request, config: AuthConfig): void {
  if (request.headers.get("origin") !== config.origin)
    throw new ApiError("FORBIDDEN");
}

export function sessionToken(request: NextRequest, config: AuthConfig) {
  const token = request.cookies.get(sessionCookie(config.secure))?.value;
  return isSessionToken(token) ? token : undefined;
}

export async function authenticateRequest(
  request: NextRequest,
  config: AuthConfig,
  db: () => Promise<Pool>,
  touch = false,
) {
  const token = sessionToken(request, config);
  if (!token) throw new ApiError("UNAUTHORIZED");
  const pool = await db();
  const session = await loadSession(pool, token, config.secret, touch);
  if (!session) throw new ApiError("UNAUTHORIZED");
  return { pool, token, session };
}
