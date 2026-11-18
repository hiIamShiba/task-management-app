import { z } from "zod";
import {
  csrfSchema,
  loginResultSchema,
  loginSchema,
  mePatchSchema,
  meSchema,
  registrationResultSchema,
  registrationSchema,
  resetConfirmSchema,
  resetRequestResultSchema,
  resetRequestSchema,
} from "./auth.ts";
import { errorDefinitions, errorEnvelopeSchema } from "./errors.ts";
import type { ErrorCode } from "./errors.ts";
import { schemas } from "./resources.ts";

const content = (name: string) => ({
  "application/json": { schema: { $ref: `#/components/schemas/${name}` } },
});
const body = (name: string) => ({ required: true, content: content(name) });
const response = (description: string, name?: string, etag = false) => ({
  description,
  headers: {
    "Cache-Control": { schema: { const: "no-store" } },
    "X-Request-ID": { schema: { type: "string", format: "uuid" } },
    ...(etag ? { ETag: { schema: { type: "string" } } } : {}),
  },
  ...(name ? { content: content(name) } : {}),
});
const errors = (...codes: ErrorCode[]) =>
  Object.fromEntries(
    codes.map((code) => [
      errorDefinitions[code][0],
      { $ref: `#/components/responses/${code}` },
    ]),
  );
const jsonErrors = [
  "BAD_REQUEST",
  "PAYLOAD_TOO_LARGE",
  "UNSUPPORTED_MEDIA_TYPE",
  "VALIDATION_ERROR",
] as const;
const sessionSecurity = [{ sessionCookie: [] }];
const csrf = {
  name: "X-CSRF-Token",
  in: "header",
  required: true,
  schema: { type: "string" },
};
const ifMatch = {
  name: "If-Match",
  in: "header",
  required: true,
  schema: { type: "string", pattern: '^"[1-9]\\d{0,9}"$' },
};

export function generateOpenApi() {
  return {
    openapi: "3.1.0",
    info: {
      title: "Task Management API",
      version: "0.5.0",
      description:
        "Accounts, sessions, password recovery, profile preferences, and shared resource contracts.",
    },
    servers: [{ url: "/api/v1" }],
    paths: {
      "/auth/csrf": {
        get: {
          summary: "Bootstrap an anonymous or session-bound CSRF token",
          security: [{}, ...sessionSecurity],
          responses: {
            200: response(
              "Token and anonymous bootstrap cookie when needed",
              "Csrf",
            ),
            ...errors("FORBIDDEN", "INTERNAL_ERROR"),
          },
        },
      },
      "/auth/register": {
        post: {
          summary: "Accept a registration without starting a session",
          parameters: [csrf],
          requestBody: body("Registration"),
          responses: {
            202: response(
              "Same acceptance for new and existing addresses",
              "RegistrationResult",
            ),
            ...errors(
              ...jsonErrors,
              "FORBIDDEN",
              "RATE_LIMITED",
              "INTERNAL_ERROR",
              "MAIL_UNAVAILABLE",
            ),
          },
        },
      },
      "/auth/login": {
        post: {
          summary: "Verify credentials and issue a new session cookie",
          parameters: [csrf],
          requestBody: body("Login"),
          responses: {
            200: response(
              "Account, session cookie, and session-bound CSRF token",
              "LoginResult",
            ),
            ...errors(
              ...jsonErrors,
              "INVALID_CREDENTIALS",
              "FORBIDDEN",
              "RATE_LIMITED",
              "INTERNAL_ERROR",
            ),
          },
        },
      },
      "/auth/password-reset/request": {
        post: {
          summary: "Accept a password recovery request",
          parameters: [csrf],
          requestBody: body("PasswordResetRequest"),
          responses: {
            202: response(
              "Same acceptance for known and unknown addresses",
              "PasswordResetRequestResult",
            ),
            ...errors(
              ...jsonErrors,
              "FORBIDDEN",
              "RATE_LIMITED",
              "INTERNAL_ERROR",
              "MAIL_UNAVAILABLE",
            ),
          },
        },
      },
      "/auth/password-reset/confirm": {
        post: {
          summary:
            "Consume a one-use reset token, replace the password, and revoke sessions",
          parameters: [csrf],
          requestBody: body("PasswordResetConfirm"),
          responses: {
            204: response("Password replaced and all account sessions revoked"),
            ...errors(
              "BAD_REQUEST",
              "PAYLOAD_TOO_LARGE",
              "UNSUPPORTED_MEDIA_TYPE",
              "FORBIDDEN",
              "INTERNAL_ERROR",
            ),
            422: response(
              "Invalid request or expired, used, or unrecognized reset link",
              "Error",
            ),
          },
        },
      },
      "/auth/logout": {
        post: {
          summary: "Revoke the current session and expire its cookie",
          security: sessionSecurity,
          parameters: [csrf],
          responses: {
            204: response("Session revoked"),
            ...errors(
              "BAD_REQUEST",
              "UNAUTHORIZED",
              "FORBIDDEN",
              "INTERNAL_ERROR",
            ),
          },
        },
      },
      "/me": {
        get: {
          summary: "Get the signed-in account and its version",
          security: sessionSecurity,
          responses: {
            200: response("Current account", "Me", true),
            ...errors("UNAUTHORIZED", "INTERNAL_ERROR"),
          },
        },
        patch: {
          summary:
            "Update the signed-in account's display name, language, or timezone",
          security: sessionSecurity,
          parameters: [csrf, ifMatch],
          requestBody: body("MePatch"),
          responses: {
            200: response("Updated account", "Me", true),
            ...errors(
              ...jsonErrors,
              "UNAUTHORIZED",
              "FORBIDDEN",
              "VERSION_CONFLICT",
              "PRECONDITION_REQUIRED",
              "INTERNAL_ERROR",
            ),
          },
        },
      },
    },
    "x-internal-services": {
      readTask: {
        output: "#/components/schemas/Task",
        ownership: "authenticated owner; missing and other-owner both 404",
      },
      renameTask: {
        input: "#/components/schemas/TaskTitlePatch",
        output: "#/components/schemas/Task",
        precondition:
          "strong If-Match; 428 missing, 422 malformed, 409 stale; check after owner lock and existence",
      },
    },
    "x-contract-rules": {
      nullability:
        "Responses include nullable fields as null. For future PATCH fields: omitted preserves; null clears only fields explicitly declared nullable. The M02 title-only patch accepts neither null nor unknown fields.",
      pagination:
        "Default 50, max 100. Cursor is opaque, HMAC-signed, owner/filter/sort bound; invalid or mismatched cursors are 422. Collection queries arrive in M09. Traversal does not promise snapshot isolation under edits.",
      concurrency:
        'Mutable resource responses use ETag: "<version>". If-Match accepts exactly one positive integer strong ETag; weak tags, wildcard, and lists are rejected. Missing/other-owner lookup precedes version checks.',
      transport:
        "64 KiB JSON maximum measured from streamed bytes, application/json, server-issued UUID request ID, no-store on success and failure. Mutations require an exact same-origin Origin and X-CSRF-Token. The server derives owner identity from a verified session.",
    },
    components: {
      securitySchemes: {
        sessionCookie: {
          type: "apiKey",
          in: "cookie",
          name: "__Host-task_session",
          description:
            "Opaque HttpOnly session cookie. Loopback HTTP uses task_session_dev.",
        },
      },
      schemas: Object.fromEntries(
        Object.entries({
          ...schemas,
          Csrf: csrfSchema,
          Login: loginSchema,
          LoginResult: loginResultSchema,
          Me: meSchema,
          MePatch: mePatchSchema,
          Registration: registrationSchema,
          RegistrationResult: registrationResultSchema,
          PasswordResetRequest: resetRequestSchema,
          PasswordResetRequestResult: resetRequestResultSchema,
          PasswordResetConfirm: resetConfirmSchema,
          Error: errorEnvelopeSchema,
        }).map(([name, schema]) => [
          name,
          z.toJSONSchema(schema, { target: "draft-2020-12", io: "input" }),
        ]),
      ),
      responses: Object.fromEntries(
        Object.entries(errorDefinitions).map(([code, [status, key]]) => [
          code,
          {
            description: `${status} ${key}`,
            headers: {
              "X-Request-ID": { schema: { type: "string", format: "uuid" } },
              "Cache-Control": { schema: { const: "no-store" } },
              ...(status === 429
                ? { "Retry-After": { schema: { type: "integer", minimum: 1 } } }
                : {}),
            },
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/Error" },
              },
            },
          },
        ]),
      ),
    },
  };
}
