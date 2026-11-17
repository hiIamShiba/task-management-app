# 06 — API Contract (Draft)

> **[PROPOSED]** REST over JSON, path prefix `/api/v1`, session HttpOnly cookies or bearer token chosen by tech lead. Returned fields snake_case. Status codes and payloads below are examples; source of truth for behavior = SRS.

Engineering update, 17/11/2026: use same-origin opaque HttpOnly cookie sessions. Codex owns the detailed [API refinement](../pre-development/technical-design.md), including CSRF bootstrap, register/reset routes, keyed errors, If-Match concurrency, paginated subtasks, and in-app notifications. That refinement supersedes the abbreviated examples here where shapes differ. Product onboarding/defaults are accepted in [the approval record](../pre-development/approval-record.md). Full OpenAPI/runtime validators are generated during feature implementation.

## 1. Common behavior

M02 engineering update, 18/11/2026: [API foundations](../api-foundations.md) and [generated OpenAPI 3.1](../openapi.json) now define runtime schemas, keyed errors, ETags, nullability, and pagination foundations. Public paths below remain planned; the initial OpenAPI has no public paths. Internal service/API-harness evidence does not imply authenticated feature endpoints.

- All endpoints except auth require authenticated user. Ownership is resolved server-side.
- Date as `YYYY-MM-DD`, time as `HH:mm` (local), UTC instants as ISO-8601 (`...Z`), timezone IANA.
- Pagination `limit`, `cursor`; max limit 100. `request_id` in error and log.
- Errors: `{"error":{"code":"VALIDATION_ERROR","message":"...","fields":{"due_time":"Requires due_date"}},"request_id":"..."}`.
- Codes: `UNAUTHORIZED` 401, `FORBIDDEN` 403, `NOT_FOUND` 404, `CONFLICT` 409, `VALIDATION_ERROR` 422, `RATE_LIMITED` 429.

## 2. Endpoints
| Method | Path | Purpose |
|---|---|---|
| POST | `/auth/login` | authenticate |
| POST | `/auth/logout` | end session |
| GET | `/me` | profile & locale |
| PATCH | `/me` | name, locale, timezone |
| GET | `/lists` | list user's lists |
| POST | `/lists` | create list |
| PATCH | `/lists/{id}` | rename |
| DELETE | `/lists/{id}` | cascade removal + series cancellation |
| GET | `/tasks` | filters/search/sort/cursor |
| POST | `/tasks` | create task |
| GET | `/tasks/{id}` | details + subtasks |
| PATCH | `/tasks/{id}` | update fields |
| DELETE | `/tasks/{id}` | delete occurrence |
| POST | `/tasks/{id}/complete` | complete incl descendants |
| POST | `/tasks/{id}/reopen` | reopen |
| POST | `/tasks/{id}/subtasks` | create child |
| GET | `/dashboard` | stats |
| GET | `/notification-preferences` | prefs |
| PATCH | `/notification-preferences` | update daily digest time |
| POST | `/push-subscriptions` | register endpoint |
| DELETE | `/push-subscriptions/{id}` | revoke endpoint |
| POST | `/recurrence-series` | create series + first instance |
| GET | `/recurrence-series/{id}` | rule |
| PATCH | `/recurrence-series/{id}` | future occurrences rule |
| DELETE | `/recurrence-series/{id}` | stop future generation |

## 3. POST /tasks example
```json
{
  "title": "Finish design review",
  "description": "Review PRD and UX",
  "list_id": "UUID",
  "priority": "high",
  "status": "todo",
  "due_date": "2026-11-20",
  "due_time": "14:30",
  "reminder_offsets_minutes": [30,60,120]
}
```
Response 201: `{"id":"UUID","...":"server-populated task fields"}`. Date-only => `due_time: null`, reminders empty. Do not allow creating regular task and series both via same payload unless API version explicitly documents it.

## 4. POST /recurrence-series example (monthly)
```json
{
  "list_id": "UUID",
  "template": {"title":"Pay monthly bills","priority":"high","due_time":"09:00","reminder_offsets_minutes":[60]},
  "start_date": "2026-11-30",
  "timezone": "Asia/Ho_Chi_Minh",
  "rule": {"frequency":"monthly","month_days":[30,31],"missing_day_policy":"use_last_day"}
}
```
Weekly: `{"frequency":"weekly","interval_weeks":2,"weekdays":[1,3,5]}` (ISO Monday=1). API validates at least one weekday/day and policy for 29..31.

## 5. Filters
`GET /tasks?view=today|upcoming|inbox|completed&list_id=...&status=...&priority=...&search=...&sort=due_date|priority|created_at&order=asc|desc&cursor=...`.

## 6. Operations & idempotency
Recurrence generation and notification dispatch are **internal workers**, not public APIs. Workers use unique idempotency keys, transactional ownership checks and retry with exponential backoff. `DELETE /lists/{id}` returns success only when business-level series cancellation is committed; stale queued jobs must become no-op. Mutation endpoints may accept `Idempotency-Key` [PROPOSED].

## 7. API completion criteria
OpenAPI 3.1 specification should be generated from finalized contract during implementation. Authentication/token choices, retries, quota, and request size need technical sign-off.
