import "server-only";
import type { NextRequest } from "next/server";
import type { Pool } from "pg";
import {
  loginSchema,
  mePatchSchema,
  registrationSchema,
} from "../../contracts/auth.ts";
import { parseJson, requireEmptyBody } from "../api/body.ts";
import { ApiError } from "../api/errors.ts";
import { handleApi, jsonResponse } from "../api/http.ts";
import { getPool } from "../db/pool.ts";
import {
  createSession,
  findCredentials,
  loadSession,
  registerAccount,
  requireSessionCsrf,
  revokeSession,
  sessionCsrf,
  updateAccount,
} from "./accounts.ts";
import { readAuthConfig, type AuthConfig } from "./config.ts";
import { csrfCookie, sessionCookie, setAuthCookie } from "./cookies.ts";
import { verifyPassword } from "./password.ts";
import { refundAttempt, reserveAttempt } from "./rate-limit.ts";
import {
  anonymousMaxAge,
  equalToken,
  isSessionToken,
  issueAnonymousCsrf,
  sessionMaxAge,
  validAnonymousCsrf,
} from "./tokens.ts";

function requireOrigin(request: Request, config: AuthConfig): void {
  if (request.headers.get("origin") !== config.origin)
    throw new ApiError("FORBIDDEN");
}

function sessionToken(
  request: NextRequest,
  config: AuthConfig,
): string | undefined {
  const token = request.cookies.get(sessionCookie(config.secure))?.value;
  return isSessionToken(token) ? token : undefined;
}

function requireAnonymousCsrf(request: NextRequest, config: AuthConfig): void {
  const csrf = request.headers.get("x-csrf-token");
  const cookie = request.cookies.get(csrfCookie(config.secure))?.value;
  if (
    !csrf ||
    !validAnonymousCsrf(config.secret, cookie) ||
    !equalToken(cookie, csrf)
  )
    throw new ApiError("FORBIDDEN");
}

type AuthHandler = (
  request: NextRequest,
  config: AuthConfig,
) => Promise<Response>;

export function createAuthHandlers(
  db: () => Promise<Pool>,
  getConfig = readAuthConfig,
) {
  const route = (handler: AuthHandler) => (request: NextRequest) =>
    handleApi(request, async () => handler(request, getConfig()));

  async function requireCsrf(request: NextRequest, config: AuthConfig) {
    requireOrigin(request, config);
    const token = sessionToken(request, config);
    const session = token
      ? await loadSession(await db(), token, config.secret)
      : null;
    if (session) {
      requireSessionCsrf(session, request.headers.get("x-csrf-token"));
      return token;
    }
    requireAnonymousCsrf(request, config);
  }

  async function authenticate(
    request: NextRequest,
    config: AuthConfig,
    touch = false,
  ) {
    const token = sessionToken(request, config);
    if (!token) throw new ApiError("UNAUTHORIZED");
    const pool = await db();
    const session = await loadSession(pool, token, config.secret, touch);
    if (!session) throw new ApiError("UNAUTHORIZED");
    return { pool, token, session };
  }

  return {
    csrf: route(async (request, config) => {
      const origin = request.headers.get("origin");
      const site = request.headers.get("sec-fetch-site");
      if (
        (origin && origin !== config.origin) ||
        (site && !["none", "same-origin"].includes(site))
      )
        throw new ApiError("FORBIDDEN");
      const token = sessionToken(request, config);
      const session = token
        ? await loadSession(await db(), token, config.secret)
        : null;
      if (token && session)
        return jsonResponse({ csrf_token: sessionCsrf(config.secret, token) });
      const cookie = request.cookies.get(csrfCookie(config.secure))?.value;
      if (validAnonymousCsrf(config.secret, cookie))
        return jsonResponse({ csrf_token: cookie });
      const csrf = issueAnonymousCsrf(config.secret);
      const response = jsonResponse({ csrf_token: csrf });
      setAuthCookie(response, config, "csrf", csrf, anonymousMaxAge);
      return response;
    }),
    register: route(async (request, config) => {
      await requireCsrf(request, config);
      const input = await parseJson(request, registrationSchema);
      const pool = await db();
      await reserveAttempt(
        pool,
        config,
        request.headers,
        "register",
        input.email,
      );
      await registerAccount(pool, input);
      return jsonResponse({ message_key: "auth.checkEmail" }, 202);
    }),
    login: route(async (request, config) => {
      const previous = await requireCsrf(request, config);
      const input = await parseJson(request, loginSchema);
      const pool = await db();
      const attempts = await reserveAttempt(
        pool,
        config,
        request.headers,
        "login",
        input.email,
      );
      const credentials = await findCredentials(pool, input.email);
      const valid = await verifyPassword(
        input.password,
        credentials?.passwordHash,
      );
      if (!credentials || !valid) throw new ApiError("INVALID_CREDENTIALS");
      await refundAttempt(pool, attempts);
      const { token, csrf } = await createSession(
        pool,
        credentials.user.id,
        config.secret,
        previous,
      );
      const response = jsonResponse({
        user: credentials.user,
        csrf_token: csrf,
      });
      setAuthCookie(response, config, "session", token, sessionMaxAge);
      setAuthCookie(response, config, "csrf", "", 0);
      setAuthCookie(
        response,
        config,
        "locale",
        credentials.user.locale,
        365 * 24 * 60 * 60,
      );
      return response;
    }),
    logout: route(async (request, config) => {
      requireOrigin(request, config);
      const { pool, token, session } = await authenticate(request, config);
      requireSessionCsrf(session, request.headers.get("x-csrf-token"));
      await requireEmptyBody(request);
      await revokeSession(pool, token);
      const response = new Response(null, { status: 204 });
      setAuthCookie(response, config, "session", "", 0);
      return response;
    }),
    me: route(async (request, config) => {
      const { session } = await authenticate(request, config, true);
      return jsonResponse(session.user, 200, session.user.version);
    }),
    patchMe: route(async (request, config) => {
      requireOrigin(request, config);
      const { pool, token, session } = await authenticate(request, config);
      const csrf = request.headers.get("x-csrf-token");
      requireSessionCsrf(session, csrf);
      const patch = await parseJson(request, mePatchSchema);
      const user = await updateAccount(
        pool,
        token,
        config.secret,
        session,
        csrf,
        request.headers.get("if-match"),
        patch,
      );
      const response = jsonResponse(user, 200, user.version);
      if (patch.locale)
        setAuthCookie(
          response,
          config,
          "locale",
          user.locale,
          365 * 24 * 60 * 60,
        );
      return response;
    }),
  };
}

export const authHandlers = createAuthHandlers(getPool);
