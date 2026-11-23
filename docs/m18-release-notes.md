# MVP v1.0.0 — Release Notes and Handover Package (Release Candidate)

Prepared on **24 November 2026 (Asia/Saigon)** on branch `codex/m18-owner-uat-release`.

> [!IMPORTANT]
> **Release Gate Status:** All engineering work packages (M00–M16), local deployment/recovery preparation (M17), and UAT/release handover preparation (M18) are complete. **MVP v1 is NOT yet marked released** until:
>
> 1. The owner selects hosting/email services and authorizes staging/production deployment (completing M17 live provider/device verification).
> 2. The owner completes and signs off [M18 Owner UAT](m18-owner-uat-checklist.md) with zero open Critical/High defects.
> 3. The owner authorizes the production rollout and `v1.0.0` tag.

## 1. Delivered Scope (MVP v1)

All **16 P0 user stories** plus the **P1 Dashboard** story are implemented and verified:

- **Accounts & Security (US-01, US-02):** Email/password registration with generic non-enumerating responses, Argon2id hashing, opaque rotating sessions with idle/absolute expiry, CSRF & exact-origin protection, rate limiting, durable encrypted email outbox, and one-use expiring password recovery links.
- **Personal Lists & Task Lifecycle (US-03, US-04, US-05, US-06, US-07):** Protected per-user Inbox, custom list CRUD with transactional cascade deletion, title-only capture with server defaults, date-only and timezone-aware date+time deadlines (DST gap/overlap safe), nested subtasks with atomic parent-subtree completion and subtree moves, optimistic concurrency (`ETag` / `If-Match`).
- **Planning, Discovery & Dashboard (US-08, US-09, US-10):** Inbox, Today, Upcoming, and Completed views; literal search, combined filters, deterministic sort, signed filter-bound cursor pagination; owner-scoped Dashboard with active, completed, and overdue counts.
- **Automation, Recurrence & Notifications (US-11, US-12, US-13, US-14, US-15):** Supervised durable Node worker with owner locks, lease recovery, and handoff guards; weekly (1/2/3-week) and monthly (days 1–31 with required missing-day policy modal) recurring series with immutable slot reservations and bounded catch-up; multi-offset deadline reminders; enabled-by-default Daily Summary with in-app Notification Center and opt-in encrypted Web Push.
- **Bilingual & Responsive UX (US-16, US-17):** Full English and Vietnamese catalog parity (216 keys), responsive 360px / tablet / desktop layouts, keyboard navigation, and WCAG 2.2 AA contrast/focus verification in Chromium, Firefox, and Windows WebKit.

## 2. Final Evidence Index

| Area                                                     | Primary Evidence                                                                                                               |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Story & UAT Traceability (AT-01–AT-17, UAT-01–UAT-26)    | [test-traceability.json](pre-development/test-traceability.json) (16/16 P0 stories + P1 dashboard mapped to executable suites) |
| Milestone Verification History (M00–M18)                 | [implementation-evidence.md](implementation-evidence.md)                                                                       |
| M16 Security, Reliability, UX & Performance Report       | [m16-release-verification.md](m16-release-verification.md)                                                                     |
| M17 Deployment, Hosting, Secrets & Restore Drill Runbook | [m17-deployment-operations.md](m17-deployment-operations.md)                                                                   |
| M18 Owner UAT Guide & Sign-Off Sheet                     | [m18-owner-uat-checklist.md](m18-owner-uat-checklist.md)                                                                       |
| API Contract & Physical Schema                           | [openapi.json](openapi.json), [database/schema.md](../database/schema.md)                                                      |
| Durable Worker & Recovery Protocol                       | [workers/README.md](../workers/README.md), [m11-worker-spike.md](m11-worker-spike.md)                                          |

## 3. Known Limitations and Deferred Scope

1. **Deferred Safari & VoiceOver Support:** Native macOS/iOS Safari keyboard navigation, VoiceOver speech verification, and Safari-specific Web Push delivery are deferred to a future milestone by owner decision (recorded in [m16-release-verification.md](m16-release-verification.md#deferred-safari-support)).
2. **Browser Push Constraints:** Browser push requires HTTPS, explicit opt-in, and OS/browser notification permission. Denied or unsupported browsers fall back cleanly to the in-app Daily Summary and task workspace.
3. **Live External Provider Verification Pending:** Transactional email (`MAIL_PROVIDER=resend`) and Web Push (`web-push` VAPID) are implemented and unit/integration tested with fakes; live mailbox receipt and live device push receipt will be verified once the owner authorizes staging provisioning.
4. **Out of Scope for v1:** Guest mode, teams/projects, assignees, collaboration, file uploads, external calendar/tool integrations, advanced analytics, and AI assistance remain out of scope per baseline decisions.

## 4. Production Promotion, Tagging, and Post-Release Checklist

Execute after owner UAT sign-off and explicit release authorization:

1. **Merge & Tag:** Merge `codex/m18-owner-uat-release` into `main` (fast-forward or merge commit per repo policy) and create an annotated tag `git tag -a v1.0.0 -m "Release MVP v1.0.0"`.
2. **Deploy (or Promote Staging):**
   - If using a separate production environment, run the [M17 release workflow](m17-deployment-operations.md#3-release-workflow): pre-migration backup → `npm run db:migrate` → deploy `web` and `worker` from image `task-management-app:<v1.0.0-sha>`.
   - If the verified staging environment is the intended release environment, freeze UAT seed accounts (delete `owner-a@uat.local` / `owner-b@uat.local` or start from a clean production DB), confirm production secrets and domain `APP_ORIGIN`, and promote the verified image directly.
3. **Post-Release Verification:**
   - Run `npm run smoke:deploy -- https://<production-origin>` and confirm all 6 checks pass with HTTPS `Secure` cookies.
   - Verify `WORKER_STARTED` and `WORKER_HEARTBEAT` logs from the supervised worker process.
   - Run `npm run ops:status -- --strict` and confirm zero alerts.
   - Perform one live core-flow sanity check: sign in, create/complete/delete a test task, confirm Dashboard updates, and verify password reset email delivery on a real mailbox.
4. **Handover:** Record the released commit SHA, tag `v1.0.0`, production URL, and backup schedule owner in [implementation-evidence.md](implementation-evidence.md), then mark MVP v1 complete in [mvp-v1-plan.md](mvp-v1-plan.md).
