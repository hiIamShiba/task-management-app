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
import { dashboardContractSchema, schemas } from "./resources.ts";
import { recurrenceSchemas } from "./recurrence.ts";
import { pushSchemas } from "./push.ts";
import {
  notificationDetailsQueryContract,
  notificationSchemas,
  notificationsQueryContract,
} from "./notifications.ts";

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
const resourceId = {
  name: "id",
  in: "path",
  required: true,
  schema: { type: "string", format: "uuid" },
};
const readResourceErrors = [
  "UNAUTHORIZED",
  "NOT_FOUND",
  "VALIDATION_ERROR",
  "INTERNAL_ERROR",
] as const;
const writeResourceErrors = [
  "UNAUTHORIZED",
  "FORBIDDEN",
  "NOT_FOUND",
  "PRECONDITION_REQUIRED",
  "INTERNAL_ERROR",
  "AUTOMATION_BUSY",
] as const;
const resourceConflict = response("Stale version or protected Inbox", "Error");
const queryParameters = (contract: z.ZodType) =>
  Object.entries(
    z.toJSONSchema(contract, { io: "input" }).properties ?? {},
  ).map(([name, schema]) => ({ name, in: "query", schema }));

export function generateOpenApi() {
  return {
    openapi: "3.1.0",
    info: {
      title: "Task Management API",
      version: "0.15.0",
      description:
        "Personal lists, planning views, task discovery, accounts, and daily notifications.",
    },
    servers: [{ url: "/api/v1" }],
    paths: {
      "/notification-preferences": {
        get: {
          summary: "Get Daily Summary settings and timezone",
          security: sessionSecurity,
          responses: {
            200: response(
              "Current notification preferences",
              "NotificationPreferences",
              true,
            ),
            ...errors(...readResourceErrors),
          },
        },
        patch: {
          summary: "Update Daily Summary time or delivery channels",
          security: sessionSecurity,
          parameters: [csrf, ifMatch],
          requestBody: body("NotificationPreferencesPatch"),
          responses: {
            200: response(
              "Updated notification preferences",
              "NotificationPreferences",
              true,
            ),
            409: response("Stale preference version", "Error"),
            ...errors(...jsonErrors, ...writeResourceErrors),
          },
        },
      },
      "/notifications": {
        get: {
          summary: "List owned in-app Daily Summaries, newest first",
          security: sessionSecurity,
          parameters: queryParameters(notificationsQueryContract),
          responses: {
            200: response(
              "Summary previews with totals and a cursor",
              "NotificationPage",
            ),
            ...errors(...readResourceErrors),
          },
        },
      },
      "/notifications/{id}": {
        parameters: [resourceId],
        get: {
          summary: "Get a summary and optionally page through one task group",
          security: sessionSecurity,
          parameters: queryParameters(notificationDetailsQueryContract),
          responses: {
            200: response("Owned Daily Summary", "NotificationSummary"),
            ...errors(...readResourceErrors),
          },
        },
        patch: {
          summary: "Mark an owned summary read",
          security: sessionSecurity,
          parameters: [csrf],
          requestBody: body("NotificationRead"),
          responses: {
            200: response("Read timestamp", "NotificationReadResult"),
            ...errors(
              ...jsonErrors,
              ...readResourceErrors,
              "FORBIDDEN",
              "AUTOMATION_BUSY",
            ),
          },
        },
      },
      "/dashboard": {
        get: {
          summary: "Count active, completed, and overdue owned tasks",
          description:
            "Counts all matching tasks, including subtasks, across the account's lists by default. Filter by an owned list, status, priority, literal search, or inclusive due-date range. Overdue tasks are active tasks at or past their deadline. Date-only tasks become overdue at the start of the next day in their applicable timezone. Timed tasks use their saved deadline instant.",
          security: sessionSecurity,
          parameters: queryParameters(dashboardContractSchema),
          responses: {
            200: response("Matching task counts", "DashboardCounts"),
            ...errors(...readResourceErrors),
          },
        },
      },
      "/lists": {
        get: {
          summary: "Get owned lists and their task counts, including Inbox",
          security: sessionSecurity,
          responses: {
            200: response("Owned lists", "TaskListCollection"),
            ...errors("UNAUTHORIZED", "INTERNAL_ERROR"),
          },
        },
        post: {
          summary: "Create a personal list",
          security: sessionSecurity,
          parameters: [csrf],
          requestBody: body("TaskListWrite"),
          responses: {
            201: response("Created list", "CountedTaskList", true),
            ...errors(
              ...jsonErrors,
              "UNAUTHORIZED",
              "FORBIDDEN",
              "INTERNAL_ERROR",
              "AUTOMATION_BUSY",
            ),
          },
        },
      },
      "/lists/{id}": {
        parameters: [resourceId],
        get: {
          summary: "Get a list and its current task count and version",
          security: sessionSecurity,
          responses: {
            200: response(
              "Owned list with its descendant-inclusive count",
              "CountedTaskList",
              true,
            ),
            ...errors(...readResourceErrors),
          },
        },
        patch: {
          summary: "Rename a personal list",
          security: sessionSecurity,
          parameters: [csrf, ifMatch],
          requestBody: body("TaskListWrite"),
          responses: {
            200: response("Renamed list", "CountedTaskList", true),
            409: resourceConflict,
            ...errors(...jsonErrors, ...writeResourceErrors),
          },
        },
        delete: {
          summary: "Permanently delete a personal list and its tasks",
          security: sessionSecurity,
          parameters: [csrf, ifMatch],
          responses: {
            204: response("List deletion committed"),
            409: resourceConflict,
            ...errors(
              "BAD_REQUEST",
              "VALIDATION_ERROR",
              ...writeResourceErrors,
            ),
          },
        },
      },
      "/tasks": {
        get: {
          summary: "Discover owned tasks and planning views",
          description:
            "Today and Upcoming contain unfinished tasks by due date in the account's current timezone. Completed contains completed tasks. Inbox uses system list membership and cannot be combined with list_id. All other views accept an owned list_id. Search is a case-insensitive literal substring of the title or description. Date bounds are inclusive. Default sort is created_at descending. Due dates sort ascending by default with nulls last in both directions. Creation timestamp and UUID break ties. The first page includes total_count. Set include_parent_titles=true to include a page-local map of direct parent IDs to titles, including parents outside the current results.",
          security: sessionSecurity,
          parameters: queryParameters(schemas.TaskCollectionQuery),
          responses: {
            200: response("Page of owned tasks", "TaskCollectionPage"),
            ...errors(...readResourceErrors),
          },
        },
        post: {
          summary: "Create a task",
          description:
            "Defaults to Inbox, medium priority, and to-do status. A time requires a date. A timezone requires a timed deadline and defaults to the profile zone.",
          security: sessionSecurity,
          parameters: [csrf],
          requestBody: body("TaskCreate"),
          responses: {
            201: response("Created task", "Task", true),
            ...errors(
              ...jsonErrors,
              "UNAUTHORIZED",
              "FORBIDDEN",
              "NOT_FOUND",
              "INTERNAL_ERROR",
              "AUTOMATION_BUSY",
            ),
          },
        },
      },
      "/tasks/{id}": {
        parameters: [resourceId],
        get: {
          summary:
            "Get an owned task, its deletion count, and a page of direct subtasks",
          security: sessionSecurity,
          parameters: queryParameters(schemas.TaskDetailsQuery),
          responses: {
            200: response(
              "Owned task, subtree count, and direct subtask page",
              "TaskDetails",
              true,
            ),
            ...errors(...readResourceErrors),
          },
        },
        patch: {
          summary:
            "Edit a task, reparent it, move its subtree, or change completion",
          description:
            "Omitted fields retain their values. An explicit null parent_task_id detaches a task. A parent must be in the resulting list and outside the selected subtree. A list change moves the entire subtree. Occurrences stay in the series list as root tasks. Completing a task completes all unfinished descendants and cancels their reminders. Reopening affects only the selected task. A nonempty reminder_offsets_minutes array requires a timed deadline. Clearing the time or date clears the offsets and cancels pending or claimed jobs. Timed edits retain the recorded zone unless a new zone is supplied.",
          security: sessionSecurity,
          parameters: [csrf, ifMatch],
          requestBody: body("TaskPatch"),
          responses: {
            200: response("Updated task", "Task", true),
            ...errors(
              ...jsonErrors,
              ...writeResourceErrors,
              "VERSION_CONFLICT",
            ),
          },
        },
        delete: {
          summary: "Permanently delete a task and its descendants",
          description:
            "Deleting an occurrence keeps its reserved date and the series continues.",
          security: sessionSecurity,
          parameters: [csrf, ifMatch],
          responses: {
            204: response("Task deletion committed"),
            ...errors(
              "BAD_REQUEST",
              "VALIDATION_ERROR",
              ...writeResourceErrors,
              "VERSION_CONFLICT",
            ),
          },
        },
      },
      "/recurrence-series": {
        post: {
          summary:
            "Create a recurring series and its first occurrence atomically",
          description:
            "The start date must match a selected ISO weekday or an effective monthly date. Weekly intervals count ISO weeks from the Monday of the start week. Monthly rules require missing_day_policy when any month_days entry is 29, 30, or 31. With skip_month, a day absent from a month is omitted. With use_last_day, it maps to the month's last date. Mapped dates are deduplicated. Each template_subtasks parent_index is a zero-based reference to an earlier entry. Omit it or supply null for a direct subtask.",
          security: sessionSecurity,
          parameters: [csrf],
          requestBody: body("RecurrenceCreate"),
          responses: {
            201: response(
              "Series and first occurrence",
              "RecurrenceCreated",
              true,
            ),
            ...errors(
              ...jsonErrors,
              "UNAUTHORIZED",
              "FORBIDDEN",
              "NOT_FOUND",
              "AUTOMATION_BUSY",
              "INTERNAL_ERROR",
            ),
          },
        },
      },
      "/recurrence-series/{id}": {
        parameters: [resourceId],
        get: {
          summary: "Get an active owned series and its template",
          security: sessionSecurity,
          responses: {
            200: response("Recurring series", "RecurrenceSeries", true),
            ...errors(...readResourceErrors),
          },
        },
        patch: {
          summary: "Edit the template and rule for ungenerated occurrences",
          description:
            "Supported fields are template (title, description, priority, due_time, reminder_offsets_minutes), template_subtasks (a complete replacement array, empty to clear), and rule (a complete rule of the current frequency). Frequency, timezone, list, start date, and any Monday anchor are fixed. Omitted fields retain their values. Template offsets require a due time. Changes apply to ungenerated dates after the last reserved date.",
          security: sessionSecurity,
          parameters: [csrf, ifMatch],
          requestBody: body("RecurrencePatch"),
          responses: {
            200: response("Updated series", "RecurrenceSeries", true),
            ...errors(
              ...jsonErrors,
              ...writeResourceErrors,
              "VERSION_CONFLICT",
            ),
          },
        },
        delete: {
          summary: "Stop a recurring series and remove future occurrences",
          description:
            "Occurrences whose original scheduled boundary has passed are retained. Future occurrences and their descendants are deleted according to the original boundary.",
          security: sessionSecurity,
          parameters: [csrf, ifMatch],
          responses: {
            204: response("Series deletion committed"),
            ...errors(
              "BAD_REQUEST",
              "VALIDATION_ERROR",
              ...writeResourceErrors,
              "VERSION_CONFLICT",
            ),
          },
        },
      },
      "/tasks/{id}/subtasks": {
        parameters: [resourceId],
        post: {
          summary: "Create a direct subtask in its parent's list",
          description:
            "Subtasks inherit the parent's owner and list and start with todo status.",
          security: sessionSecurity,
          parameters: [csrf],
          requestBody: body("SubtaskCreate"),
          responses: {
            201: response("Created subtask", "Task", true),
            ...errors(
              ...jsonErrors,
              "UNAUTHORIZED",
              "FORBIDDEN",
              "NOT_FOUND",
              "INTERNAL_ERROR",
              "AUTOMATION_BUSY",
            ),
          },
        },
      },
      "/push-subscriptions": {
        get: {
          summary:
            "List active device IDs and the public application server key",
          security: sessionSecurity,
          responses: {
            200: response(
              "Owned push devices and public key",
              "PushSubscriptionList",
            ),
            ...errors("UNAUTHORIZED", "INTERNAL_ERROR"),
          },
        },
        post: {
          summary: "Register an opted-in browser device",
          description:
            "Validates the HTTPS push service host and encrypts the endpoint and browser keys. Re-registering the same owned endpoint retains its ID.",
          security: sessionSecurity,
          parameters: [csrf],
          requestBody: body("PushSubscriptionCreate"),
          responses: {
            201: response("Owned device ID", "PushSubscription"),
            503: response(
              "Push transport unavailable or owner work busy",
              "Error",
            ),
            ...errors(
              ...jsonErrors,
              "UNAUTHORIZED",
              "FORBIDDEN",
              "PUSH_SUBSCRIPTION_CONFLICT",
              "INTERNAL_ERROR",
            ),
          },
        },
      },
      "/push-subscriptions/{id}": {
        parameters: [resourceId],
        delete: {
          summary: "Revoke one owned browser device",
          security: sessionSecurity,
          parameters: [csrf],
          responses: {
            204: response("Device revoked"),
            ...errors(
              "BAD_REQUEST",
              "VALIDATION_ERROR",
              "UNAUTHORIZED",
              "FORBIDDEN",
              "NOT_FOUND",
              "AUTOMATION_BUSY",
              "INTERNAL_ERROR",
            ),
          },
        },
      },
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
              "RATE_LIMITED",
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
              "AUTOMATION_BUSY",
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
        "Responses include nullable fields as null. Omitted PATCH fields preserve their values. An explicit null description clears it. Inbox labels are localized by the client using is_system.",
      pagination:
        "Default 50, max 100. Cursor is opaque, HMAC-signed, and bound to the owner and filters; invalid or mismatched cursors are 422. Traversal does not promise snapshot isolation under edits.",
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
          ...recurrenceSchemas,
          ...pushSchemas,
          ...notificationSchemas,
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
              ...(status === 429 || code === "AUTOMATION_BUSY"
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
