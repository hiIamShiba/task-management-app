# M17 — Deployment Candidate and Operational Recovery

Prepared on **24 November 2026 (Asia/Saigon)** on branch `codex/m17-deployment-candidate` from `codex/m16-release-verification` (`c981daf`).

**Status:** Local deployment packaging, production transactional email adapter, health/readiness endpoints, release workflow, operator scripts, and backup/restore drill are **complete and verified locally**. Live staging provisioning, real external mailbox receipt, and real-device Web Push verification remain **pending owner service selection, credentials, and deployment authorization**.

## 1. Runtime Architecture and Hosting Options

The release candidate builds into one revisioned container image ([Dockerfile](../Dockerfile)) that runs three distinct roles:

| Process / Job            | Command              | Database Role       | Notes                                                                                              |
| ------------------------ | -------------------- | ------------------- | -------------------------------------------------------------------------------------------------- |
| Migration job (one-shot) | `npm run db:migrate` | `task_app_migrator` | Runs once per release before starting new web/worker containers.                                   |
| Web server               | `npm run start`      | `task_app_runtime`  | Stateless Next.js 16 server on port 3000; probes `/api/health` and `/api/ready`.                   |
| Durable worker           | `npm run worker:run` | `task_app_runtime`  | Single supervised process; 30s graceful `SIGTERM` stop period; emits `WORKER_HEARTBEAT` every 30s. |

> [!IMPORTANT]
> PostgreSQL connections for both `web` and `worker` must use **direct connections or session-level pooling** (never transaction-level pooling such as PgBouncer transaction mode) because owner advisory locks and backend session identity are required for deletion/worker safety. Production `DATABASE_URL` must specify `sslmode=verify-full` or `sslmode=verify-ca`.

### Owner Hosting and Provider Decision Matrix

No paid account or external deployment is provisioned by this milestone. Choose one hosting stack and email provider before authorizing staging deployment:

| Component           | Option A (Managed PaaS — lowest ops)                                                    | Option B (Single VPS + Managed DB — lowest cost)                                                                | Requirements                                                                                                    |
| ------------------- | --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Web + Worker        | Render / Fly.io / Railway (1 web service + 1 background worker from `Dockerfile`)       | Linux VPS (2 vCPU, 2–4 GB RAM) running [compose.production.yaml](../compose.production.yaml) behind Caddy HTTPS | Node 24 image, HTTPS termination, overwrite `AUTH_CLIENT_IP_HEADER` at proxy.                                   |
| PostgreSQL 18       | Managed Postgres (Neon / Supabase / Render / RDS / Cloud SQL) with daily backups + PITR | Managed Postgres or dedicated PostgreSQL 18 with encrypted off-host dumps                                       | Verified TLS (`sslmode=verify-full`), separate `task_app_migrator` and `task_app_runtime` roles.                |
| Transactional Email | Resend (`MAIL_PROVIDER=resend`, free tier up to 3,000 emails/month)                     | Any HTTPS provider implementing `src/server/ports.ts` `Mail`                                                    | Verified sending domain (SPF/DKIM/DMARC), sending-only API key, plain-text recovery mail without link tracking. |
| Web Push            | Built-in `web-push` VAPID (no third-party push SaaS needed)                             | Same                                                                                                            | Generate VAPID pair via `npx --no-install web-push generate-vapid-keys`; set `PUSH_ENCRYPTION_KEYS`.            |

## 2. Production Configuration and Secret Management

Required secrets and settings for deployed environments (see [.env.example](../.env.example)):

- **Database:** `DATABASE_URL` (`task_app_runtime`, `sslmode=verify-full`), `MIGRATION_DATABASE_URL` (`task_app_migrator`, `sslmode=verify-full`, supplied only to migration jobs).
- **Origin & Proxy:** `APP_ORIGIN` (exact `https://...` origin without trailing slash), `AUTH_CLIENT_IP_HEADER` (single-IP header overwritten by the trusted reverse proxy).
- **Cryptographic Secrets (all distinct, 32+ random bytes):** `AUTH_SECRET`, `CURSOR_SECRET`, `MAIL_OUTBOX_KEY`.
- **Transactional Email:** `MAIL_PROVIDER=resend`, `MAIL_API_KEY` (sending-scoped key), `MAIL_FROM` (verified sender). Implemented in [provider.ts](../src/server/mail/provider.ts) using native HTTPS without redirect following, sending `Idempotency-Key: <job-uuid>` and plain-text bodies only.
- **Web Push (optional; leaving empty disables browser push cleanly):** `PUSH_VAPID_PUBLIC_KEY`, `PUSH_VAPID_PRIVATE_KEY`, `PUSH_VAPID_SUBJECT`, `PUSH_ENCRYPTION_KEYS`, `PUSH_ENCRYPTION_VERSION`.

### Secret Rotation Procedures

| Secret                 | Rotation Procedure                                                                                                                                                                              |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PUSH_ENCRYPTION_KEYS` | Add new version (e.g. `"2"`) to JSON keyring in both `web` and `worker`, set `PUSH_ENCRYPTION_VERSION=2`, deploy, run `npm run push:rotate-keys` until it reports `0`, then remove old version. |
| `MAIL_OUTBOX_KEY`      | Drain pending `app.email_jobs` (`npm run ops:status`), pause registration/reset or accept brief expiry of in-flight outbox items, deploy new key to `web` and `worker` simultaneously.          |
| `AUTH_SECRET`          | Rotating invalidates existing sessions; deploy to `web` during a maintenance window or accept user re-login.                                                                                    |
| `CURSOR_SECRET`        | Rotating invalidates in-flight pagination cursors; clients recover automatically on reload/retry.                                                                                               |
| `PUSH_VAPID_*`         | Browsers bind push subscriptions to the VAPID public key; rotating requires revoking old subscriptions and user re-enrollment.                                                                  |
| `MAIL_API_KEY`         | Issue a new sending-scoped key in the provider dashboard, update `worker`, restart, then revoke the old key.                                                                                    |

## 3. Release Workflow

The release pipeline is defined in [.github/workflows/release.yml](../.github/workflows/release.yml):

1. **Verify:** `npm ci`, `npm run check`, `npm run test:unit`, `npm run test:integration`, `npm run test:e2e`.
2. **Build:** `docker build -t task-management-app:<git-sha> .`
3. **Pre-migration Backup:** Take a point-in-time snapshot or logical `pg_dump` before running migrations.
4. **Migrate Once:** Run `npm run db:migrate` with `MIGRATION_DATABASE_URL` against the target database.
5. **Rollout Web & Worker:** Deploy the new `<git-sha>` image to `web` (wait for `GET /api/ready` to return `200`) and `worker` (send `SIGTERM` with at least a 30-second grace period so in-flight provider handoffs complete).
6. **Post-Deploy Smoke Check:** Run `npm run smoke:deploy -- https://<your-origin>` to verify `/api/health`, `/api/ready`, CSRF bootstrap and `HttpOnly; SameSite=Lax; Secure` cookie flags, anonymous API denial (`/api/v1/me` -> 401), protected route redirect (`/app/today` -> `/login`), and `/push-worker.js` security headers.
7. **Queue & Heartbeat Check:** Confirm `WORKER_STARTED` and `WORKER_HEARTBEAT` in worker logs and run `npm run ops:status -- --strict`.

## 4. Schema Migration Rollback and Roll-Forward Policy

Every schema change in [database/migrations/](../database/migrations/) is additive and forward-only in production. Do not run destructive `DROP TABLE` / `DROP COLUMN` rollbacks against live user data; instead roll forward with a corrective migration or restore from the pre-migration backup snapshot.

| Migration                              | Scope                                                                                                                                | Strategy if Release Fails                                 |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------- |
| `1794960000000_foundation.sql`         | Core tables (`users`, `auth_sessions`, `task_lists`, `tasks`, `notification_preferences`, `audit_events`, `auth_rate_limit_buckets`) | Initial baseline; restore empty DB if failed.             |
| `1795046400000_account_recovery.sql`   | `password_reset_tokens`, `email_jobs`                                                                                                | Additive; roll forward or restore pre-migration backup.   |
| `1795132800000_task_lifecycle.sql`     | Task/list version triggers and cascade integrity                                                                                     | Additive/trigger; roll forward with corrective migration. |
| `1795219200000_reset_mail_intake.sql`  | Reset mail intake constraints                                                                                                        | Additive; roll forward.                                   |
| `1795305600000_deadline_calendar.sql`  | Deadline date/time/zone/instant fields and checks                                                                                    | Additive; roll forward or restore pre-migration backup.   |
| `1795392000000_subtask_pagination.sql` | Subtask pagination indexes                                                                                                           | Index-only; safe to keep or drop index if needed.         |
| `1795478400000_durable_automation.sql` | Recurrence, reminders, push subscriptions, jobs, deliveries, handoffs, in-app notifications                                          | Additive; roll forward or restore pre-migration backup.   |
| `1795564800000_weekly_recurrence.sql`  | Weekly recurrence constraints and series audit                                                                                       | Additive; roll forward.                                   |
| `1795651200000_monthly_recurrence.sql` | Monthly recurrence day sets and missing-day policy                                                                                   | Additive; roll forward.                                   |
| `1795737600000_deadline_reminders.sql` | Reminder offsets on tasks/series and reminder planning                                                                               | Additive; roll forward.                                   |
| `1795824000000_daily_summary.sql`      | `digest_plans`, `digest_tasks`, local-day expiry                                                                                     | Additive; roll forward.                                   |

## 5. Fresh-Database Migration and Backup/Restore Drill

Executed on **24 November 2026** on Windows (Node 24.11.0, PostgreSQL 18 in Docker) using `npm run ops:restore-drill` ([scripts/backup-restore-drill.ts](../scripts/backup-restore-drill.ts)):

1. Provisioned a fresh disposable database and applied all **11** migrations from scratch.
2. Seeded an account, Inbox, preserved list/task, weekly recurring series, a deleted list (whose records must never resurrect), and a simulated crashed worker lease (`status = 'processing'`, expired `lease_until`).
3. Captured a full logical backup via `pg_dump --format=plain --no-owner` (**77,577 bytes**).
4. Restored the backup into a separate, completely empty isolated database via `psql -v ON_ERROR_STOP=1`.
5. Connected as the restricted `task_app_runtime` role and executed a worker recovery cycle (`runWorker(..., { once: true })`).

| Measured Phase                          | Local Drill Result |
| --------------------------------------- | -----------------: |
| Fresh 11-migration apply                |             126 ms |
| `pg_dump` logical backup (77,577 bytes) |             179 ms |
| Isolated empty DB `psql` restore        |             370 ms |
| Worker restart & expired lease recovery |              81 ms |

**Drill Assertions Verified:**

- Preserved list, task, and recurring series occurrence intact after restore.
- Deleted list and its tasks stayed absent after restore and worker restart (zero resurrection).
- Expired worker lease recovered cleanly (`0` stale processing leases remaining).

### Agreed Backup & Retention Baseline (For Owner Confirmation)

- **Owner:** Project owner (automated via chosen managed PostgreSQL provider).
- **Retention:** Automated daily full backups retained for **30 days**, plus WAL Point-in-Time Recovery (7 days) if supported by the chosen database tier.
- **Recovery Targets:** RPO ≤ 15 minutes (with PITR) or ≤ 24 hours (daily dump only); RTO ≤ 30 minutes (provision target DB, restore snapshot, point `web`/`worker`, run `ops:status` and `smoke:deploy`).

## 6. Monitoring, Alerts, and Incident Recovery

| Signal              | Check / Source                                                                            | Alert Threshold                      | Operator Action                                                                                                                                       |
| ------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web liveness        | `GET /api/health`                                                                         | Non-200 for 30s                      | Restart `web` container; inspect process logs.                                                                                                        |
| Web readiness       | `GET /api/ready`                                                                          | Non-200 for 30s                      | Check PostgreSQL reachability, TLS cert, and `task_app_runtime` role.                                                                                 |
| Worker heartbeat    | Structured log `WORKER_HEARTBEAT`                                                         | Missing for > 90s                    | Check supervisor status; inspect `WORKER_EXIT_FAILURE` logs; restart worker.                                                                          |
| Queue age           | `npm run ops:status -- --strict`                                                          | Pending email or notification > 300s | Verify worker is running and external provider (Resend / Web Push) is reachable.                                                                      |
| Stale handoff guard | `app.notification_handoffs` via `ops:status`                                              | Guard older than 120s                | Confirm the exact `worker_id` process is stopped, then run `npm run worker:resolve-handoff -- --worker-stopped WORKER_ID USER_ID JOB_ID LEASE_TOKEN`. |
| Unknown deliveries  | `app.email_jobs` (`state='unknown'`) / `app.notification_deliveries` (`status='unknown'`) | Any spike                            | Do not blind-retry (provider may have accepted); inspect provider dashboard by `Idempotency-Key` / job UUID before advising affected users.           |

## 7. Known Browser Notification Limitations

- **Supported browsers (verified in M16):** Desktop/mobile Chromium, Firefox, and Windows WebKit (push closed-tab test verified in Chromium).
- **Deferred:** Native macOS/iOS Safari keyboard/VoiceOver verification and Safari-specific Web Push delivery are deferred by owner decision.
- **Permission & Delivery:** Browser push requires explicit user opt-in, HTTPS, and OS/browser notification permission. When push is denied, unsupported, or unsubscribed, the in-app Daily Summary and task workspace remain fully functional.

## 8. Remaining M17 External Verification Checklist

Once the owner selects hosting/email services and authorizes staging deployment:

1. Provision PostgreSQL 18, `web`, and `worker` with production secrets and `MAIL_PROVIDER=resend`.
2. Run `npm run db:migrate`, start `web` and `worker`, and execute `npm run smoke:deploy -- https://<staging-origin>` (verifying HTTPS `Secure` cookies).
3. Register a real test account and trigger password recovery; confirm actual mailbox receipt in both English and Vietnamese with working non-rewritten links.
4. Configure VAPID + `PUSH_ENCRYPTION_KEYS`, enroll a real supported browser device, trigger a timed reminder and Daily Summary push, and record live receipt.
5. Record staging results and move to M18 owner UAT sign-off.

# Authenticated release smoke

Before migrating the release database, provision a dedicated PostgreSQL login named
`task_app_verifier` with no memberships, schema creation privileges, or table
grants. Set its password through the database provider's secret mechanism. In
the target database, grant the login `CONNECT`. The verification migration
grants the permissions below when the role already exists. Apply these grants
manually if you create the role after applying the migration. Keep this login
in the operator job, outside the web and worker environments.

```sql
GRANT USAGE ON SCHEMA app TO task_app_verifier;
GRANT EXECUTE ON FUNCTION
  app.provision_verification_account(uuid, text, text),
  app.cleanup_verification_account(uuid),
  app.expired_verification_accounts()
  TO task_app_verifier;
```

Inject `VERIFICATION_DATABASE_URL` for that login with `sslmode=verify-full`
for a remote database. Set `APP_ORIGIN` to the canonical public origin and
`VERIFICATION_MAILBOX` to an operator-controlled mailbox that accepts plus
aliases. Run `npm run smoke:deploy -- --authenticated`. The job generates an
alias and password in memory. The ordinary login consumes the credential once
and its only session expires within the same 15-minute window. The smoke checks
personalized identity, credential reuse denial, task persistence through
completion and deletion, and session revocation after logout.

Each run attempts exact-ID cleanup even when a check fails. If it is
interrupted or cleanup is blocked, rerun
`npm run smoke:deploy -- --cleanup-expired` after the 15-minute window. This
sweeps only expired verification IDs and is safe to retry. The normal
authenticated smoke retries expired cleanup before provisioning its next
account. Retain the redacted smoke output with the release SHA.
