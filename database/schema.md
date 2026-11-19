# Physical schema

The executable sources are the [foundation migration](migrations/1794960000000_foundation.sql), [account recovery migration](migrations/1795046400000_account_recovery.sql), [task lifecycle migration](migrations/1795132800000_task_lifecycle.sql), [reset-mail intake migration](migrations/1795219200000_reset_mail_intake.sql), [deadline calendar migration](migrations/1795305600000_deadline_calendar.sql), and [subtask pagination migration](migrations/1795392000000_subtask_pagination.sql). Tables are in `app` and migration bookkeeping is in `app_private`.

| Table                      | Implemented fields and invariants                                                                                                                                                                                                                                                       |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`                    | UUID, unique trimmed lowercase email, bounded password hash/display name, vi/en locale, PostgreSQL-known timezone, timestamps/positive version. Insert trigger atomically creates one Inbox/default preferences.                                                                        |
| `auth_sessions`            | UUID, owned user FK, unique SHA-256-shaped token hash, CSRF hash, creation/expiry/last-seen/revocation. M04 uses seven-day absolute and 24-hour idle expiry.                                                                                                                            |
| `password_reset_tokens`    | UUID, owned user FK, unique SHA-256 token hash, expiry, and use timestamp. The owner lock serializes password changes, outstanding token invalidation, and session creation.                                                                                                            |
| `email_jobs`               | UUID, owned user FK, template kind, AES-256-GCM payload, expiry, state, attempt count, next eligible attempt, and lease deadline. Terminal states clear both the payload and the lease.                                                                                                 |
| `task_lists`               | UUID, owner, trimmed 1–200-code-point name, system identity, timestamps/version. Unique `(id,user_id)` and one system Inbox per owner. Trigger rejects Inbox deletion/rename/demotion and custom-list promotion; owning-user deletion may cascade its Inbox.                            |
| `tasks`                    | UUID, owner/list/nullable parent, trimmed 1–200-code-point title, nullable description ≤10,000 code points, priority low/medium/high/urgent, status todo/in_progress/completed, nullable due date/time/zone/instant and completion timestamp, timestamps/version. Defaults medium/todo. |
| `notification_preferences` | Owner PK/FK, digest enabled by default, local time 06:00, positive schedule revision/version, timestamps. Timezone stays on users. No dispatcher yet.                                                                                                                                   |
| `audit_events`             | UUID, request UUID, nullable actor UUID, task or list resource UUID, event code/outcome, timestamp. Records task title changes and committed task or list deletion. Runtime insert/select only.                                                                                         |
| `auth_rate_limit_buckets`  | Hashed bucket/window composite PK, positive attempt count, expiry after window start, expiry index. M04 reserves attempts across processes and prunes expired buckets.                                                                                                                  |

```mermaid
erDiagram
  users ||--o{ auth_sessions : owns
  users ||--o{ password_reset_tokens : owns
  users ||--o{ email_jobs : owns
  users ||--|{ task_lists : owns
  users ||--|| notification_preferences : configures
  task_lists ||--o{ tasks : contains
  tasks o|--o{ tasks : parents
```

Tasks reference lists by `(list_id,user_id)` and parents by `(parent_task_id,user_id,list_id)`, preventing cross-owner/list relationships. The service defers the parent foreign key during atomic subtree moves. The database rejects self-parenting, and the service rejects cycles under the shared owner lock. Identity/owner changes on users/lists/tasks are rejected by triggers. Resource UUIDs come from the application except the automatically created system Inbox.

Task deadline shape is exactly undated, date-only, or date+time+zone+instant. Absolute values use `timestamptz`, local dates use `date`, times use `time(0)` with minute precision. Infinity is rejected on deadlines/completion. The server sets a completion timestamp when a task becomes completed and clears it on reopen. The task schedule revision advances when its deadline changes. A profile zone change advances the digest revision and each affected standalone date-only task's revision and ETag within the same transaction. Reads resolve its boundary from the current profile zone, including for rows written before M07.

Future occurrence inserts can supply `scheduled_local_date`, `scheduled_timezone`, and `scheduled_due_boundary_utc` together. A trigger protects all three after insertion. Occurrence edits use separate editable deadline fields, and date-only occurrence boundaries use the scheduled zone. The original scheduled boundary remains available for recurrence generation.

Updates on users/lists/tasks/preferences advance version/update timestamp, preserving creation time. Task insertion/deletion/move advances affected list versions. Parent membership changes also advance ancestor task versions. List/task deletion cascades descendants in the same transaction as the audit record. All service mutations require owner-first locking. Row locks follow lists → future series → tasks → future jobs, with sibling UUIDs sorted. Owner advisory keys canonicalize UUID case for future workers.

Indexes cover email, token lookup and expiry, ready mail jobs and leases, owner Inbox, owner/status/due/id filtering, task pagination by owner, list and direct parent, list and parent FKs, audit requests, and rate-limit expiry. Audit actor and resource identifiers retain metadata after deletion.
