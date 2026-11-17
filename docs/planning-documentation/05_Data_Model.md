# 05 — Logical Data Model / ERD

> **[PROPOSED]** Logical schema, not finalized physical migration; DB engine left to technical design. Preserve Team-ready expansion without implementing team UI in v1.

Engineering update, 17/11/2026: PostgreSQL is the selected engine. Codex owns the [physical schema/transaction design](../pre-development/technical-design.md), which elaborates this conceptual draft, including session/reset tables, a persistent recurrence slot ledger, revisioned jobs, and a single source for user timezone. Product defaults are accepted under [D-01..D-11](../pre-development/approval-record.md); no migration or concurrency result is implied by approval.

## 1. ERD

M02 engineering update, 18/11/2026: [physical schema](../../database/schema.md) and [SQL migration](../../database/migrations/1794960000000_foundation.sql) implement users/sessions/lists/tasks/preferences/audit/rate-limit storage with restricted roles and ownership constraints. Remaining automation entities below are future design, not current tables. See [executed evidence](../implementation-evidence.md).

```mermaid
erDiagram
  USER ||--o{ TASK_LIST : owns
  USER ||--o{ TASK : owns
  USER ||--|| NOTIFICATION_PREFERENCE : configures
  USER ||--o{ PUSH_SUBSCRIPTION : registers
  TASK_LIST ||--o{ TASK : contains
  TASK_LIST ||--o{ RECURRENCE_SERIES : contains
  RECURRENCE_SERIES ||--o{ TASK : generates
  TASK ||--o{ TASK : subtasks
  TASK ||--o{ TASK_REMINDER : has
  TASK ||--o{ NOTIFICATION_JOB : schedules
  USER ||--o{ NOTIFICATION_JOB : receives
```

## 2. Tables
### users
`id UUID PK`, `email CITEXT UNIQUE`, `password_hash`, `display_name`, `locale ENUM(vi,en) DEFAULT vi`, `timezone VARCHAR(64)`, `created_at`, `updated_at`.

### task_lists
`id UUID PK`, `user_id FK users`, `name`, `is_system BOOL DEFAULT false`, `created_at`, `updated_at`, `deleted_at nullable` [soft-delete optional]. Unique user/system Inbox.

### tasks
`id UUID PK`, `user_id FK`, `list_id FK`, `parent_task_id FK tasks nullable`, `series_id FK nullable`, `title VARCHAR(200)`, `description TEXT`, `priority ENUM(low,medium,high,urgent)`, `status ENUM(todo,in_progress,completed)`, `due_date DATE nullable`, `due_time TIME nullable`, `due_timezone VARCHAR(64) nullable`, `due_at_utc TIMESTAMP nullable`, `scheduled_local_date DATE nullable`, `completed_at TIMESTAMP nullable`, `created_at`, `updated_at`. Constraints: `(due_time IS NULL OR due_date IS NOT NULL)`; parent must have same owner/list (app + DB safeguards).

### recurrence_series
`id UUID PK`, `user_id FK`, `list_id FK`, `template_title`, `template_description`, `template_priority`, `template_due_time nullable`, `timezone`, `frequency ENUM(weekly,monthly)`, `interval_weeks SMALLINT nullable`, `weekdays SMALLINT[] nullable`, `month_days SMALLINT[] nullable`, `missing_day_policy ENUM(skip_month,use_last_day) nullable`, `start_date DATE`, `is_active BOOL`, `last_generated_slot DATE nullable`, `created_at`, `updated_at`, `cancelled_at nullable`. CHECK weekly interval in (1,2,3); days range valid; 29/30/31 requires policy.

### task_reminders
`id UUID PK`, `task_id FK ON DELETE CASCADE`, `offset_minutes INT >=0`, `fire_at_utc TIMESTAMP`, `status ENUM(pending,sent,cancelled,failed)`, unique `(task_id, offset_minutes)`.

### notification_preferences
`user_id PK/FK`, `daily_summary_enabled BOOL`, `daily_summary_local_time TIME DEFAULT '06:00'`, `timezone`, `updated_at`.

### push_subscriptions
`id UUID PK`, `user_id FK`, `endpoint_hash UNIQUE`, `encrypted_subscription_json`, `created_at`, `last_used_at`, `revoked_at`.

### notification_jobs
`id UUID PK`, `user_id FK`, `task_id nullable FK`, `series_id nullable FK`, `kind ENUM(digest,due)`, `scheduled_for_utc`, `idempotency_key UNIQUE`, `status ENUM(pending,processing,sent,failed,cancelled)`, `attempts`, `last_error`, `created_at`, `updated_at`.

## 3. Integrity
- Foreign keys + owner checks on API; recommend composite `(id,user_id)` constraints where possible.
- Delete-list transaction marks linked series inactive **before** job processing; queued worker rechecks `series.is_active/list.is_deleted` before insert/send. Handle concurrent jobs via locks or serializable transaction as needed.
- Unique recurring instance key `(series_id, scheduled_local_date)` if collision policy=one task/day; timezone must be anchored.
- Indexes `tasks(user_id,status,due_date)`, `tasks(list_id)`, `tasks(series_id,scheduled_local_date)`, `notification_jobs(status,scheduled_for_utc)`.
- If retention/audit requires soft delete, user-visible deletion remains permanent and physical purge can happen asynchronously; do not let scheduler resurrect tasks.

## 4. Future Projects/Teams
[PROPOSED] Reserve conceptual `workspace_id` or ownership abstraction in service layer; v1 personal workspace is implicit, not a visible product object. Future migration to `workspaces`, `memberships`, `projects`, `task_assignees` can be additive. Do **not** allow cross-user task access in v1 merely because schema mentions workspaces.
