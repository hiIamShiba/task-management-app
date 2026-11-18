# Physical schema

The executable sources are the [foundation migration](migrations/1794960000000_foundation.sql) and [account recovery migration](migrations/1795046400000_account_recovery.sql). Tables are in `app` and migration bookkeeping is in `app_private`.

| Table                      | Implemented fields and invariants                                                                                                                                                                                                                                                       |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`                    | UUID, unique trimmed lowercase email, bounded password hash/display name, vi/en locale, PostgreSQL-known timezone, timestamps/positive version. Insert trigger atomically creates one Inbox/default preferences.                                                                        |
| `auth_sessions`            | UUID, owned user FK, unique SHA-256-shaped token hash, CSRF hash, creation/expiry/last-seen/revocation. M04 uses seven-day absolute and 24-hour idle expiry.                                                                                                                            |
| `password_reset_tokens`    | UUID, owned user FK, unique SHA-256 token hash, expiry, and use timestamp. The owner lock serializes password changes, outstanding token invalidation, and session creation.                                                                                                            |
| `email_jobs`               | UUID, owned user FK, template kind, AES-256-GCM payload, expiry, state, attempt count, next eligible attempt, and lease deadline. Terminal states clear both the payload and the lease.                                                                                                 |
| `task_lists`               | UUID, owner, trimmed 1–200-code-point name, system identity, timestamps/version. Unique `(id,user_id)` and one system Inbox per owner. Trigger rejects Inbox deletion/rename/demotion and custom-list promotion; owning-user deletion may cascade its Inbox.                            |
| `tasks`                    | UUID, owner/list/nullable parent, trimmed 1–200-code-point title, nullable description ≤10,000 code points, priority low/medium/high/urgent, status todo/in_progress/completed, nullable due date/time/zone/instant and completion timestamp, timestamps/version. Defaults medium/todo. |
| `notification_preferences` | Owner PK/FK, digest enabled by default, local time 06:00, positive schedule revision/version, timestamps. Timezone stays on users. No dispatcher yet.                                                                                                                                   |
| `audit_events`             | UUID, request UUID, nullable actor UUID, task resource UUID, event code/outcome, timestamp. Initial event `TASK_TITLE_CHANGED`. No content, email, password, token, or free-form payload. Runtime insert/select only.                                                                   |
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

Tasks reference lists by `(list_id,user_id)` and parents by `(parent_task_id,user_id,list_id)`, preventing cross-owner/list relationships. Parent FK is deferrable (initially immediate) for later atomic subtree moves; self-parenting is rejected. Longer cycle prevention is an M08 service concern under the shared owner lock. Identity/owner changes on users/lists/tasks are rejected by triggers. Resource UUIDs come from the application except the automatically created system Inbox.

Task deadline shape is exactly undated, date-only, or date+time+zone+instant. Absolute values use `timestamptz`, local dates use `date`, times use `time(0)` with minute precision. Infinity is rejected on deadlines/completion. Completion timestamp exists iff status is completed. Calendar/overdue semantics are M07. Description null clears the value; future nullable PATCH deadline fields use explicit null to clear and omission to preserve. The current mutation service changes title only.

Updates on users/lists/tasks/preferences advance version/update timestamp, preserving creation time. Task insertion/deletion/move advances affected list versions for deletion-confirmation counts. Same-list content edits do not change membership versions. List/task deletion cascades descendants in current tables. All service mutations require owner-first locking; row locks follow lists → future series → tasks → future jobs, with sibling UUIDs sorted. The helper currently locks implemented list/task resources. Owner advisory keys canonicalize UUID case and remain stable for future workers.

Indexes cover email, token lookup and expiry, ready mail jobs and leases, owner Inbox, owner/status/due/id filtering, list and parent FKs, audit requests, and rate-limit expiry. Audit actor and resource identifiers retain metadata after deletion.
