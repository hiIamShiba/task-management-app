# API contracts

[Generated OpenAPI 3.1](openapi.json) derives from `src/contracts` Zod validators. Run `npm run api:generate` after contract edits. `npm run api:check` rejects drift.

## Accounts and sessions

Bootstrap with `GET /auth/csrf`, then send the returned value in `X-CSRF-Token` on each mutation with the matching same-origin cookies. The pre-sign-in CSRF cookie lasts ten minutes. A successful login rotates the presented active session and returns the current account and its session-bound CSRF token. A session lasts at most seven days and expires after 24 idle hours. The server revokes it on logout. Changing the shared authentication secret invalidates existing sessions and CSRF tokens.

Registration accepts new and existing email addresses with the same `202` envelope and creates new accounts without a session. The account, Inbox, notification defaults, and encrypted welcome message commit together. Existing accounts receive a queued access message in their saved locale.

`POST /auth/password-reset/request` accepts `{email}` and returns the same `202` envelope for known and unknown addresses. The token hash and encrypted mail for a known account commit before the response. Registration and reset requests each have independent limits of five attempts per normalized address and 20 per peer IP per hour. A failed queue transaction returns a localized `503` with retry copy.

`POST /auth/password-reset/confirm` accepts `{token,password}` and returns `204` after committing the password replacement, revoking all account sessions, and closing outstanding reset links. Confirmation allows 20 attempts per client IP per fixed one-hour window and returns `429` with `Retry-After` when the limit is reached. The token expires 30 minutes after issuance. A used, expired, or unrecognized token returns `422` with `RESET_LINK_INVALID`. On the website, the reset link carries its token in the browser fragment. The page removes that fragment from the current history entry and sends the token only in the confirmation request body. The reset page sends `Referrer-Policy: no-referrer`. [Account mail worker](../workers/README.md)

`GET /me` reads the signed-in account. Use its ETag as `If-Match` on `PATCH /me` to change the display name, language, or IANA timezone. The server uses the verified session to choose the account. A saved locale takes precedence over the anonymous language cookie. Changing the timezone advances the digest schedule revision and the versions and schedule revisions of the owner's standalone date-only tasks in the same transaction.

Set `APP_ORIGIN` to the browser-facing origin, including the port if non-default. On HTTPS, configure `AUTH_CLIENT_IP_HEADER` with a dedicated header name and have the reverse proxy replace it with a single validated peer address. Route all application traffic through that proxy. Share the same random `AUTH_SECRET` across web instances. HTTPS uses host-prefixed Secure, HttpOnly, SameSite=Lax cookies. `TASK_APP_LOCAL=1` supports the production-build tests with explicit HTTP and PostgreSQL loopback configuration.

Login limits are 10 failures per normalized address and 30 per peer IP in a 15-minute window. Registration allows five attempts per address and 20 per IP in an hour. PostgreSQL reserves attempts across instances before password hashing and refunds both login buckets after valid credentials or when the verifier is at capacity. The application caps concurrent Argon2id work at four per process. [OWASP password storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)

## Personal lists and tasks

- `GET /lists` returns owned lists in `{items}` with Inbox first. `POST /lists` accepts `{name}` and returns the created list and its ETag. `GET /lists/{id}` returns the list's current `task_count` and ETag. With that version, `PATCH` renames the list and `DELETE` returns 204 after the cascade and audit commit. The protected Inbox rejects rename and deletion with `409 SYSTEM_LIST_PROTECTED`. Clients localize its name using `is_system`.
- `GET /tasks` discovers tasks across the owner's lists. Scope to Inbox with `view=inbox`, to a custom list with `list_id`, or to a planning view with `view=today|upcoming|overdue|completed`. Planning views also accept an owned `list_id`. Dated tasks remain in their lists.
- `POST /tasks` requires `title`. Writable fields include `description`, `list_id`, `priority`, `status`, the deadline fields, and `reminder_offsets_minutes`. The server defaults to Inbox, medium, and to do. Titles and list names trim to 1–200 Unicode code points. Descriptions allow up to 10,000 code points. The session supplies ownership and the server supplies completion timestamps.
- `GET /tasks/{id}` returns `{task,task_count,subtasks:{items,next_cursor}}` and the task ETag. Occurrences also include `recurrence:{series_id,active,timezone}`. The count includes the selected task and every descendant. Each subtask page contains direct children in newest-first order. Send `subtask_cursor` to continue and open a child by ID to see its children.
- `POST /tasks/{id}/subtasks` requires a title and accepts description, priority and deadline fields. The child inherits its parent's list and owner and starts to do. The response is 201 with the created task and its ETag.
- `PATCH /tasks/{id}` takes a nonempty subset of the creation fields and optional `parent_task_id`. Omitted fields keep their values. An explicit null clears the description or detaches a task, depending on the field. A new parent must be in the resulting list, outside the selected subtree, and owned by the caller. Occurrences stay at the root of their series list. Other root tasks can move with their subtree. Completing a task completes all unfinished descendants with one transaction timestamp. Reopening affects only the selected task. `DELETE` returns 204 after the owned subtree and audit commit.
- Task insertions, moves, and removals advance the affected list versions. Hierarchy membership changes also advance the affected ancestors' task versions. Refresh the count and require a new confirmation after a deletion conflict. Completion and deletion cancel work for affected tasks in the same transaction.

## Planning and discovery

Today includes unfinished tasks whose stored `due_date` equals the current date in the account's timezone. Upcoming includes unfinished tasks dated after that day. Undated and overdue tasks remain available in their lists. The Completed view includes completed tasks across lists. The `status` filter intersects with the selected view and accepts `active`, `all`, `completed`, `todo`, and `in_progress`. It defaults to `active` except in Completed.

Overdue includes unfinished tasks from the instant their deadline is reached. For timed tasks this is `due_at_utc`. For date-only tasks it is the start of the following local day in the scheduled timezone for a recurring occurrence, or the current account timezone otherwise. Undated and completed tasks are excluded.

Request `GET /api/v1/tasks?view=overdue&include_parent_titles=true` to include a `parent_titles` object on that page. For example, if a returned child has `"parent_task_id": "89f67e4b-76b0-43b0-b01c-fca4631690b2"`, the response can include `"parent_titles": {"89f67e4b-76b0-43b0-b01c-fca4631690b2": "Release checklist"}` even when the parent itself is outside the overdue results. Look up each child by its direct parent ID. The map is empty when the page has no children and omitted when the option is absent.

Combine `search`, `status`, `priority`, `list_id`, `date_from`, and `date_to`. Search trims the input and matches literal text in the title or description without regard to case. Date bounds are inclusive and require a due date. An inverted range is invalid. Sort by `created_at`, `due_date`, or `priority`, with order `asc` or `desc`. The API defaults to newest first. Due dates default to ascending, with undated rows last in both directions. Priorities default to urgent through low. The creation timestamp and UUID break ties in the selected direction.

The first page includes `total_count` for the filtered query. Later pages use the same signed scope and omit the count. Planning cursors also bind to the resolved local date. At local midnight, reload Today or Upcoming to start a new traversal. Each page reads a current database snapshot, so edits between requests can change later results.

`GET /dashboard` returns `{active,completed,overdue}` for the signed-in owner across Inbox and personal lists, including subtasks. It accepts the same search, status, priority, list, and due-date filters as `GET /tasks`. The default dashboard scope includes every status. Active counts include to-do and in-progress tasks. Overdue is the subset of active tasks at or past `due_boundary_utc`. An empty scope returns three zeros.

## Deadlines

Send a calendar date as `YYYY-MM-DD` and an optional local time as `HH:mm`. A time requires a date. Supply an IANA zone for a timed task or let creation use the saved profile zone. The server stores the entered wall time and resolves its UTC instant. In a DST gap it uses the first valid instant after the gap. In an overlap it uses the earlier instant.

On PATCH, changing the wall date or time keeps the recorded zone. When an occurrence gets its first timed deadline, it defaults to the series zone. A timed edit with `due_timezone: null` selects the current profile zone. Clearing the time keeps the date. Clearing the date also clears its time, zone, and instant.

Task responses include `due_boundary_utc`, the instant at which an unfinished task becomes overdue. It is null for undated tasks. A date-only deadline ends at the start of the next date in the applicable zone. Occurrences use their series zone and standalone tasks use the current profile zone. A timed deadline ends at its recorded instant.

## Deadline reminders and browser devices

Set `reminder_offsets_minutes` to any unique combination of 0, 15, 30, 60, 120, and 1440 minutes. A nonempty selection requires a date and time. Clearing the date or time clears the selection and cancels old jobs. Changing a deadline or its offsets replaces the old revision. Reopening schedules only future fire times for the selected task. The API returns the saved selections even when a fire time has passed. A recurring template accepts the same offsets for newly generated occurrences.

`GET /push-subscriptions` returns the owner’s active device IDs and `application_server_key`, which is null when Web Push is unavailable. The browser requests permission from an explicit user action before it subscribes. `POST /push-subscriptions` accepts `{endpoint,keys:{p256dh,auth}}` and returns 201 with the owned ID. POST and DELETE require session CSRF protection. Re-registering an owned endpoint preserves its ID. An endpoint already bound to another account yields 409. `DELETE /push-subscriptions/{id}` revokes the device and erases the stored endpoint and key material.

Push carries the task title, localized due time, and a link to the authenticated task page. Device and job status records represent provider outcomes. [OpenAPI contract](openapi.json), [worker operations](../workers/README.md#deadline-push)

## Daily Summary and notification center

- `GET /notification-preferences` returns the summary time, independent in-app and push flags, timezone, and ETag. Use that ETag and session CSRF on `PATCH` to change one or more writable summary preferences. Change timezone through `PATCH /me`. The local time defaults to 06:00, the in-app channel defaults to on, and summary push defaults to off.
- `GET /notifications` returns owned Daily Summaries newest first, with a signed `next_cursor` when more exist. It defaults to 20 entries and accepts up to 100. Each entry has a local date, read timestamp, and a five-task preview with totals for Today and later this week through Sunday.
- `GET /notifications/{id}` returns the same summary. Pass `group=today|this_week` and an optional one-based `page` to page through that group 25 tasks at a time. The other group retains its preview. Completed and removed tasks disappear from the summary.
- `PATCH /notifications/{id}` with `{"read":true}` and session CSRF sets the read timestamp. Repeated calls return the original timestamp. Missing and foreign IDs return the same 404.

## Recurring series

`POST /recurrence-series` takes an owned list ID, a task template, an optional array of template subtasks, a matching start date, a schedule timezone, and a weekly or monthly rule. Weekly rules select distinct ISO weekdays and repeat every 1, 2, or 3 weeks from the Monday of the initial week. Subtask `parent_index` values refer to earlier rows in the array. The 201 response contains `{series,first_instance}` and the series ETag.

Monthly rules select distinct `month_days` from 1 to 31. Selecting 29, 30, or 31 requires `missing_day_policy`. The `skip_month` policy omits each missing selected day. The `use_last_day` policy maps missing days to the month's final date and collapses collisions into one occurrence. The start date must match an effective date, such as 28 February 2027 for days 29, 30, and 31 under `use_last_day`.

`GET /recurrence-series/{id}` returns the active series and its current ETag. PATCH accepts template fields, a replacement subtask array, and a complete rule of the existing frequency. Schedule changes start a new revision after the last reserved date. The timezone, list, start date, frequency, and any Monday anchor are fixed after creation.

Deleting an occurrence removes its subtree and retains the slot reservation. Deleting a series stops generation and removes occurrences with original boundaries in the future. Past occurrences remain available. Deleting a list also removes its series and their full history. [OpenAPI contract](openapi.json)

## Shared transport contracts

Every adapter response uses `Cache-Control: no-store` and a server-generated UUID `X-Request-ID`. Callers cannot choose that ID. Errors are `{error:{code,message_key,params,fields},request_id}`; field entries have keys/parameters. Errors/logs exclude raw SQL, configuration values, input bodies, Zod prose, and driver objects. Keys exist in both baseline language catalogs. Rate-limit errors include `minutes`, with `Retry-After` in seconds when supplied.

Task, list, profile, and notification-preference mutations may return `503 AUTOMATION_BUSY` with `Retry-After` in seconds if a notification handoff is unresolved or the owner lock wait times out. The caller can retry the mutation with the same precondition. [Worker and deletion protocol](m11-worker-spike.md)

JSON requires `application/json` (optional charset), no compression, and ≤65,536 streamed bytes. The parser counts actual UTF-8 bytes even when Content-Length is absent/false, cancels oversized streams, and rejects malformed JSON/UTF-8. Status 400 denotes unreadable input, 413 size, 415 media/encoding, and 422 validation.

Mutable responses return `ETag: "<version>"`. Mutations check ownership/existence under owner lock, lock relevant list/task rows in order, then check If-Match: 428 absent, 422 malformed (weak tags/wildcards/lists/leading zeros unsupported), 409 stale. Missing/other-owner IDs yield identical 404 before version errors. Positive integer versions advance through triggers. A stale write cannot overwrite the current title; audit failure rolls the write back.

Task and subtask pagination default to 50 rows and accept up to 100. A null `next_cursor` ends the traversal. The API signs cursors with `CURSOR_SECRET` and binds each to the owner and the full collection scope or parent ID. Each cursor contains the precise PostgreSQL creation timestamp and UUID tie-breaker, plus the primary sort value when needed. Rotating the key invalidates outstanding cursors. Reloading starts a fresh page. Tampered or mismatched cursors return 422.

Integration tests invoke production adapters against disposable PostgreSQL databases. The browser suite exercises account, task, and list flows against the production build. [Implementation evidence](implementation-evidence.md)
