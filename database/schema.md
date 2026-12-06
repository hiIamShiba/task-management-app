# Physical schema

Tables are in `app` and migration bookkeeping is in `app_private`. [Executable migrations](migrations/)

| Table                      | Implemented fields and invariants                                                                                                                                                                                                                                                       |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`                    | UUID, unique trimmed lowercase email, bounded password hash/display name, vi/en locale, PostgreSQL-known timezone, timestamps/positive version. Insert trigger atomically creates one Inbox/default preferences.                                                                        |
| `auth_sessions`            | UUID, owned user FK, unique SHA-256-shaped token hash, CSRF hash, creation/expiry/last-seen/revocation. M04 uses seven-day absolute and 24-hour idle expiry.                                                                                                                            |
| `verification_accounts`    | User PK/FK with cascade deletion, indexed 15-minute expiry, optional consumption timestamp. First login consumes the credential and creates a session that expires with the verification account.                                                                                       |
| `password_reset_tokens`    | UUID, owned user FK, unique SHA-256 token hash, expiry, and use timestamp. The owner lock serializes password changes, outstanding token invalidation, and session creation.                                                                                                            |
| `email_jobs`               | UUID, owned user FK, template kind, AES-256-GCM payload, expiry, state, attempt count, next eligible attempt, and lease deadline. Terminal states clear both the payload and the lease.                                                                                                 |
| `task_lists`               | UUID, owner, trimmed 1–200-code-point name, system identity, timestamps/version. Unique `(id,user_id)` and one system Inbox per owner. Trigger rejects Inbox deletion/rename/demotion and custom-list promotion; owning-user deletion may cascade its Inbox.                            |
| `tasks`                    | UUID, owner/list/nullable parent, trimmed 1–200-code-point title, nullable description ≤10,000 code points, priority low/medium/high/urgent, status todo/in_progress/completed, nullable due date/time/zone/instant and completion timestamp, timestamps/version. Defaults medium/todo. |
| `notification_preferences` | Owner PK/FK, in-app digest enabled by default, browser push opt-in, local time 06:00, positive schedule revision/version, timestamps. Timezone stays on users.                                                                                                                          |
| `audit_events`             | UUID, request UUID, nullable actor UUID, task or list resource UUID, event code/outcome, timestamp. Records task title changes and committed task or list deletion. Runtime insert/select only.                                                                                         |
| `auth_rate_limit_buckets`  | Hashed bucket/window composite PK, positive attempt count, expiry after window start, expiry index. M04 reserves attempts across processes and prunes expired buckets.                                                                                                                  |

```mermaid
erDiagram
  users ||--o{ auth_sessions : owns
  users ||--o| verification_accounts : verifies
  users ||--o{ password_reset_tokens : owns
  users ||--o{ email_jobs : owns
  users ||--|{ task_lists : owns
  users ||--|| notification_preferences : configures
  task_lists ||--o{ tasks : contains
  tasks o|--o{ tasks : parents
```

Tasks reference lists by `(list_id,user_id)` and parents by `(parent_task_id,user_id,list_id)`, preventing cross-owner/list relationships. The service defers the parent foreign key during atomic subtree moves. The database rejects self-parenting, and the service rejects cycles under the shared owner lock. Identity/owner changes on users/lists/tasks are rejected by triggers. Resource UUIDs come from the application except the automatically created system Inbox.

Task deadline shape is exactly undated, date-only, or date+time+zone+instant. Absolute values use `timestamptz`, local dates use `date`, times use `time(0)` with minute precision. Infinity is rejected on deadlines/completion. The server sets a completion timestamp when a task becomes completed and clears it on reopen. The task schedule revision advances when its deadline changes. A profile zone change advances the digest revision and each affected standalone date-only task's revision and ETag within the same transaction. Reads resolve its boundary from the current profile zone, including for rows written before M07.

Occurrence inserts supply `scheduled_local_date`, `scheduled_timezone`, and `scheduled_due_boundary_utc` together. A trigger protects all three after insertion. Occurrence edits use separate editable deadline fields, and date-only occurrence boundaries use the scheduled zone. A nullable owned series reference links generated occurrences. The series DELETE operation records cancellation and retains that link on historical tasks.

Updates on users, lists, tasks, series, and preferences advance the version and update timestamp, preserving creation time. Task insertion, deletion, and move advance affected list versions. Parent membership changes also advance ancestor task versions. List or task deletion cascades descendants in the same transaction as the audit record. Row locks follow the shared owner key, then lists, series, tasks, and jobs with sibling UUIDs sorted.

Indexes cover email, token lookup and expiry, ready mail jobs and leases, owner Inbox, owner/status/due/id filtering, task pagination by owner, list and direct parent, list and parent FKs, audit requests, and rate-limit expiry. Audit actor and resource identifiers retain metadata after deletion.

The operator-only `task_app_verifier` login can execute the functions that provision a synthetic account, list expired verification IDs, and clean up a verification account by exact ID. It has no direct table grants. Cleanup shares the owner lock with login and removes the verification user's audit events and dependent records. The runtime role can read verification rows and update only their consumption timestamp. [Verification account migration](migrations/1795910400000_verification_accounts.sql)

## Automation

| Table                          | Implemented fields and invariants                                                                                                                                                                                                                                                                          |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `recurrence_series`            | Owner and list, template fields, calendar rule and zone, schedule revision, generation cursor and next evaluation, optional cancellation. Weekly day sets and interval, monthly day sets and missing-day policy, and template reminder offsets have database checks.                                       |
| `recurrence_template_subtasks` | Owned series hierarchy, separate template UUIDs, and unique position within each parent. Template ancestry stays within its own series.                                                                                                                                                                    |
| `recurrence_slots`             | Unique series and effective local date. Each reservation stores its immutable boundary and revision. Task deletion clears the task reference and stamps deletion while retaining the reservation. List deletion cascades all reservations.                                                                 |
| `task_reminders`               | Owned task, approved offset, fire instant, cancellation, and unique task, offset, and revision.                                                                                                                                                                                                            |
| `push_subscriptions`           | Owned device UUID, unique endpoint hash, authenticated ciphertext and key version, last acceptance and revocation. Revocation erases the ciphertext and preserves delivery history.                                                                                                                        |
| `notification_jobs`            | Owned recurrence evaluation, due reminder, or daily digest identity, with schedule revision, next attempt, and lease. Unique per series and revision, reminder, or owner and local date. Partial ready and expiry indexes support claiming. Domain foreign keys carry list scope and cascade cancellation. |
| `notification_deliveries`      | One attempt history summary per job and subscription. Tracks pending, accepted, failed, cancelled, and unknown with retry time, attempt count, and acceptance timestamp.                                                                                                                                   |
| `notification_handoffs`        | At most one committed provider intent per owner. It references the exact job lease and delivery and prevents cascade deletion or replacement of that lease while a call may still start. It stores the worker process UUID for recovery.                                                                   |
| `in_app_notifications`         | One row per owned job, with content key, parameters, timestamps, and optional owned list and task links. Linked rows cascade with the deleted resource.                                                                                                                                                    |

Service mutations and the worker enforce the dispatch guard and share the resource lock order. [Worker protocol](../docs/m11-worker-spike.md)

Daily Summary adds an indexed `digest_plans` row per owner for their next planning check. Preference creation initializes it. The migration seeds existing owners so the next cycle can plan their current local day. The job records its local-day expiry. Owned `digest_tasks` links capture membership at dispatch and cascade when a notification or task is deleted. Displayed task data comes from current owned task rows, and completed items are filtered on read. [Daily Summary migration](migrations/1795824000000_daily_summary.sql)

Weekly series must match the initial weekday on insert. Later rule revisions can remove that weekday while retaining the original Monday anchor. The series DELETE operation records its audit event in the same transaction as cancellation and future task removal. [Weekly recurrence migration](migrations/1795564800000_weekly_recurrence.sql)

Monthly inserts validate the start date against the selected days and missing-day policy. The existing constraint requires an explicit policy for days 29–31. Both frequencies use the same immutable slot reservation, keyed by the series and effective local date. [Monthly recurrence migration](migrations/1795651200000_monthly_recurrence.sql)

Tasks store the selected reminder offsets. Deadline, offset, completion, and reopen changes advance the task schedule revision. The planner creates one job per eligible offset and cancels work from stale revisions in the same transaction. Series templates supply offsets to new occurrences, whose planner skips historical fire times. [Reminder migration](migrations/1795737600000_deadline_reminders.sql)
