# Implementation evidence

This index records executed milestone checks. Product acceptance remains governed by the [MVP v1 plan](mvp-v1-plan.md) and [acceptance traceability](pre-development/test-traceability.json).

## M01 — Reproducible verification baseline

**Status:** complete on 18 November 2026 (Asia/Saigon). **Branch:** `codex/m01-verification-baseline`. **Base revision:** `f8c4064` (MVP implementation plan). The M01 code and this record are delivered together in the commit titled `fix: restore reproducible M01 verification baseline`. Resolve its exact revision with:

```sh
git log -1 --format=%H --grep="^fix: restore reproducible M01 verification baseline$"
```

### Diagnosis and correction

- The original `next build` failed in `src/app/globals.css` while Turbopack started its PostCSS evaluation process: “node process exited before we could connect to it with exit code: 0.” It reproduced inside and outside the Codex Windows sandbox, and again outside it after a fresh dependency install. Raising sandbox permissions and reinstalling dependencies did not resolve this failure.
- `npm ci` independently rejected the original lockfile for a missing `@emnapi/wasi-threads@2.2.0` entry. Reconciliation with `npm install --package-lock-only --ignore-scripts` exposed a second missing `@emnapi/core@2.0.0-beta.2` entry; a second reconciliation completed the optional dependency graph. The repaired lockfile passes an ordinary `npm ci`. Direct dependency versions are unchanged; this is not a framework upgrade.
- Production builds now explicitly use `next build --webpack`, the [supported Next.js 16 opt-out](https://nextjs.org/docs/app/guides/upgrading/version-16#opting-out-of-turbopack). The same application, CSS, PostCSS configuration, and runtime compile and render successfully through Webpack, including after removing the generated `.next` directory. This isolates the observed failure to the Turbopack CSS subprocess path in this Windows environment; its underlying upstream/runtime cause is not proven, and Turbopack is not claimed repaired.
- A separate sandbox restriction blocked Webpack prerender output with `EPERM` creating `.next/server/app/_global-error.segments/_global-error`. Build/browser verification therefore ran with normal host permissions. Docker named-pipe access and host TCP connections also required host permissions. This execution prerequisite is distinct from the Turbopack failure, which persisted with host permissions.
- Installed third-party skill scripts under `.agents/` caused 17 lint warnings. App linting/formatting now exclude that tooling; formatting also excludes its generated `skills-lock.json`. Those existing untracked files were not edited or included in M01.
- The smoke suite now checks compiled Tailwind `max-w-3xl`, base padding, and body margin, alongside HTTP status, title, visible content, runtime errors, and overflow. A successful unstyled placeholder cannot satisfy these CSS assertions.

### Environment and executed results

Windows 11, PowerShell, Node.js **24.11.0**, npm **11.6.1**, Next.js **16.4.6**, Playwright **1.65.1** with its Chromium installation, and PostgreSQL **18.7** through Docker Desktop's Linux engine. `.nvmrc`, the package manifest, and the lockfile remain the runtime/dependency sources of truth. Local port 3100 was available for the production smoke server; PostgreSQL was published at localhost:5433.

| Command / check                                         | Result                                                                                                          |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `npm ci`                                                | Passed after lockfile repair: 481 packages installed, 488 audited, zero reported vulnerabilities.               |
| `npm run setup` (twice)                                 | Passed; existing ignored `.env` preserved both times.                                                           |
| `npm run check`                                         | Passed: ESLint, framework type generation, TypeScript, handoff integrity, and formatting.                       |
| `npm run test:unit`                                     | Exit 0; **no test files**. Empty-suite allowance is still explicit; no unit/business coverage is claimed.       |
| `npx playwright install chromium`                       | Passed; pinned browser available.                                                                               |
| `npm run test:e2e`                                      | Passed production build/start and **2/2** Chromium smoke tests: desktop and 360 × 800 mobile.                   |
| Fresh `.next`, then `npm run test:e2e`                  | Passed again: production build and **2/2** smoke checks without an existing build cache.                        |
| `docker compose up -d --wait postgres`                  | Passed; existing local database healthy, persistent volume retained.                                            |
| Host TCP + authenticated SQL below                      | Passed through the configured host port; SQL returned `1`.                                                      |
| `git check-ignore .env node_modules .next test-results` | All four ignored. No secrets or generated artifacts included.                                                   |
| Hosted CI                                               | **Not run:** `git remote -v` is empty. Workflow uses the same install/setup/check/unit/browser/build procedure. |

Database checks, without printing credentials (PowerShell for Docker Desktop, with default port 5433):

```powershell
docker compose exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -c "SELECT current_database(), current_user, version();"'
docker compose exec -T postgres sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" psql -h host.docker.internal -p 5433 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -c "SELECT 1 AS connectivity;"'
node --env-file=.env --input-type=module -e "import { createConnection } from 'node:net'; const database = new URL(process.env.DATABASE_URL); const connection = createConnection({ host: database.hostname, port: Number(database.port || 5432) }); connection.setTimeout(5000); connection.on('connect', () => { console.log('PostgreSQL host TCP connection succeeded.'); connection.end(); }); connection.on('timeout', () => { console.error('PostgreSQL host TCP connection timed out.'); connection.destroy(); process.exitCode = 1; }); connection.on('error', (error) => { console.error(error.code); process.exitCode = 1; });"
```

No application SQL tables or migration tooling are introduced. Database ownership/integration tests and a CI database service belong to M02.

### Review and remaining scope

From a fresh checkout in a normal host terminal, run:

```sh
npm ci
npm run setup
npm run db:up
npm run check
npm run test:unit
npx playwright install chromium
npm run test:e2e
```

On Linux CI, install Chromium system dependencies with `npx playwright install --with-deps chromium`, as configured in the workflow. The workflow's Ubuntu execution remains unverified until a remote is configured.

For owner review, run `npm start` after the build and open [localhost:3000](http://localhost:3000). Expect the foundation placeholder, constrained desktop content width, and no horizontal overflow at 360px. Owner visual review is **not recorded as performed**; the current browser evidence is automated. Playwright stops its own port-3100 server after tests; the local PostgreSQL service remains available.

Evidence maps to `SETUP-SMOKE` in [test-traceability.json](pre-development/test-traceability.json) and [tests/e2e/setup.spec.ts](../tests/e2e/setup.spec.ts). **No AT-01–AT-17 or UAT-01–UAT-26 is complete.** At M01's checkpoint, M02 was next. The dev command still uses Next.js's default Turbopack; if the same subprocess error occurs there, use `npm run dev -- --webpack`. M01 verifies production execution only.

## M02 — Persistence, API, ownership, and test foundations

**Status:** complete on 18 November 2026 (Asia/Saigon), with hosted CI execution pending a configured Git remote. **Branch:** `codex/m02-persistence-foundations`. **Base revision:** `3f5d1b1` (completed M01). Code and evidence are delivered together in `feat: establish M02 persistence and API foundations`; resolve its exact revision with:

```sh
git log -1 --format=%H --grep="^feat: establish M02 persistence and API foundations$"
```

### Delivered scope

- [Versioned SQL migration](../database/migrations/1794960000000_foundation.sql) and [physical schema](../database/schema.md): users, hashed-token session storage, protected Inbox/lists, nested task storage, preferences, metadata-only audit, and hashed rate-limit buckets. Composite FKs enforce same owner/list relationships; title/state/deadline/version checks and triggers protect persistence. Automation tables are intentionally absent.
- [Role/schema provisioning](../database/provision.mjs) and [migration runner](../database/migrate.mjs): separate nonprivileged migration/runtime logins, privately tracked forward migrations, repeatable setup, lazy privilege-checked runtime pool, explicit shutdown, and deterministic owner/list/task locking. All production resource SQL is parameterized and owner-qualified. Runtime cannot DDL/truncate/disable triggers/switch roles/access migration history or change audit records.
- [API foundations](api-foundations.md): strict Zod contracts, [generated OpenAPI](openapi.json) with drift checking, 64 KiB streamed JSON bound, keyed errors with VI/EN copy keys, safe request UUID/logging, no-store, ETags/If-Match, nullability/pagination rules, and HMAC-signed owner/filter-bound cursors. OpenAPI has no public paths; internal task read/title-update service proves the boundary without pretending authentication/CRUD routes exist.
- [Disposable database harness](../tests/support/disposable-database.mjs), two-owner/nested-tree fixtures, API harness, and fake Clock/Calendar/Mail/Push adapters. Explicit local maintenance configuration and random harness-owned names replace destructive existing-database resets. CI now supplies PostgreSQL 18 and actually invokes `test:integration`; empty unit suites no longer pass.
- Dependencies checked against current official documentation through Context7: `pg` **8.23.1**, Zod **4.6.7**, `server-only` **0.0.1**, `node-pg-migrate` **9.0.0**, `@types/pg` **8.23.1**, supported by pinned Node 24. Migration-tool peers require pg/types below 9. A scoped `glob` **14.0.3** override removes three introduced moderate development-dependency advisories; migrations/fresh install pass with that override. No framework upgrade. The final install surfaced a separate existing-toolchain picomatch advisory, recorded below.

### Executed verification

Windows 11, PowerShell, Node.js **24.11.0**, npm **11.6.1**, PostgreSQL **18.7** via Docker Desktop on localhost:5433, and the pinned Next.js/Chromium toolchain from M01. Docker/TCP/build/browser commands use normal host permissions as previously documented. No real accounts or application data were seeded.

| Command / check                        | Result                                                                                                                                                               |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm ci`                               | Passed: 519 installed/526 audited. Final audit reports 16 high development-tool findings from the picomatch chain.                                                   |
| `npm audit --omit=dev`                 | Zero production dependency vulnerabilities.                                                                                                                          |
| `npm run setup`                        | Upgraded only the exact M01 local default and added M02 keys; subsequent repeated runs preserved `.env`. Custom values are not replaced.                             |
| `docker compose up -d --wait postgres` | Existing service healthy; persistent volume retained.                                                                                                                |
| `npm run db:provision`                 | Restricted application roles and application/private schemas ready. Existing role passwords are not rotated.                                                         |
| `npm run db:migrate` (twice)           | First run applied 1 migration to development; second applied 0. No development records were reset.                                                                   |
| `npm run check`                        | Passed ESLint, Next route types/strict TypeScript, handoff integrity (213 VI/EN keys), generated OpenAPI drift, and Prettier.                                        |
| `npm run test:unit`                    | **13/13** passed in [API/environment unit suite](../tests/unit/api-foundations.test.ts).                                                                             |
| `npm run test:integration`             | **25/25** passed in [real PostgreSQL suite](../tests/integration/foundations.test.ts), with fresh migration + repeat no-op and automatic temporary database cleanup. |
| `npm run test:e2e`                     | Production Webpack build/start and **2/2** desktop/360px CSS/browser smoke checks passed. No public feature routes exist.                                            |
| Hosted GitHub Actions                  | Not executed: repository has no remote. Workflow provisions PostgreSQL and runs unit, real integration, and browser checks.                                          |

The first real integration run exposed nullable timezone validation rejecting undated tasks; the SQL function is now STRICT so null remains valid while unknown non-null zones fail. A merged Vitest include list initially ran unit files during integration; the separate integration config now replaces that list. OpenAPI generation now uses project Prettier settings so formatting cannot create false drift. Final results above are after these corrections.

### Assertions and review

Dependency limitation: the final full audit reports GHSA-fc5q-39xc-vjpf, repeated-extglob ReDoS in picomatch ≤4.0.7, with 16 findings propagated through existing ESLint/Vitest/Vite tooling. The registry offers no patched release (`npm view picomatch version versions` lists 4.0.7 as latest at this check). These tools process repository-controlled glob patterns; the production audit is clean. Recheck for a patched upstream release; no working framework/test dependency was downgraded to silence audit output.

`M02-FOUNDATIONS` in [traceability](pre-development/test-traceability.json) links the executable suites. Unit coverage includes malformed/unknown-field input, UTF-8 byte limits with absent/lying Content-Length, exact bound, cancellation, invalid encoding, safe logs/IDs, localized keyed errors, strict versions, Unicode limits, signed cursor tampering/owner/filter mismatch, environment rejection, and unsafe test-target rejection before connecting.

Integration coverage includes role denials; exactly one protected Inbox/default preferences; failed user/default transaction rollback; same-owner/list parent FKs/self-parent denial; invalid titles/descriptions/status/deadlines; date-only/timed serialization; identical missing/other-owner 404; 428/409/ETag; SQL-injection-shaped title stored as data; metadata-only correlated audit; one winner for concurrent equal-version writes; sorted owner-qualified locks; audit-write failure rolling back the service mutation; failure after partial nested writes/deletion restoring task/list versions; and list cascade rollback/commit preserving another owner's data.

These are partial foundations for AT-01/03/04/06/07/09/16. **No full AT story or UAT scenario is complete.** Session authentication, password hashing/recovery, public endpoints, product UI, longer-cycle checks/subtree services, timezone/DST resolution, actual query pagination, workers/automation, and real mail/push belong to later milestones. Runtime SQL roles are shared; services enforce authorization (no row-level security claim). Fake provider/calendar adapters do not prove external delivery or calendar correctness.

To review locally, run the setup/migration commands in [database setup](../database/README.md), then `npm run check`, `npm run test:unit`, `npm run test:integration`, and `npm run test:e2e`. Inspect [schema](../database/schema.md) and [OpenAPI](openapi.json); the web UI remains the verified placeholder. Owner manual review is not recorded as performed. M03, the bilingual responsive shell, is next.

## M03 — Bilingual responsive shell

Completed on 18 November 2026 in Asia/Saigon. Branch `codex/m03-bilingual-shell` starts at M02 revision `0d230d3`. The code and this evidence are in the milestone commit identified by the command below.

```sh
git log -1 --format=%H --grep="^feat: deliver M03 bilingual responsive shell$"
```

- `/` opens a clearly labeled shell preview with sample tasks. The desktop sidebar and mobile drawer share the planned navigation. The editor sits alongside the task list at desktop widths and fills the screen at tablet and mobile widths. Preview edits live in memory and reset on reload.
- The [runtime catalogs](../src/messages/catalog.ts) contain 234 Vietnamese/English keys each. Vietnamese is the anonymous default, matching new accounts. The pre-login language switch uses an allowlisted first-party cookie and updates the server-rendered document language. Date-only formatting preserves the stored day. Timed formatting takes an explicit IANA timezone.
- Sample editing demonstrates labeled fields, inline errors, success announcements, and unsaved-change protection. The Interface states view shows loading, empty, retry, version conflict, and expired-session copy. Native modal dialogs contain keyboard focus and restore it on dismissal.

### Executed verification

Windows 11 with PowerShell, Node.js 24.11.0, npm 11.6.1, Next.js 16.4.6 with Webpack, and the pinned Playwright Chromium binary. PostgreSQL 18 ran in Docker Desktop on localhost:5433. Chromium used desktop, 768px tablet, and 360px mobile viewports.

| Command                    | Result                                                                                                  |
| -------------------------- | ------------------------------------------------------------------------------------------------------- |
| `npm run check`            | Lint, route generation, TypeScript, handoff, OpenAPI drift, and formatting checks passed.               |
| `npm run test:unit`        | 18 passed. Five new checks cover runtime catalog parity, formatting, and locale resolution.             |
| `npm run test:integration` | 25 passed against the isolated PostgreSQL test database.                                                |
| `npm run test:e2e`         | 24 passed. The production build and browser suite cover both languages, three widths, and keyboard use. |

The [traceability record](pre-development/test-traceability.json) links this as partial evidence for AT-16 and AT-17. M04 covers sign-in and authenticated preference persistence. Full product-flow checks, screen-reader review, and owner UAT remain pending. Hosted CI awaits a configured remote.

For local review after installing dependencies, run `npm run dev -- --webpack` and open [localhost:3000](http://localhost:3000). Switch languages, open a sample task, and try the editor or the Interface states view. The preview runs without a database connection.

## M04 — Secure accounts and sessions

Completed on 18 November 2026 in Asia/Saigon. Branch `codex/m04-secure-accounts` starts at M03 commit `98c2156`. The code and evidence are in the milestone commit identified below.

```sh
git log -1 --format=%H --grep="^feat: deliver M04 secure accounts and sessions$"
```

- Vietnamese and English registration and login, guarded `/app` pages, and safe post-login return paths. The product entry point is `/`. The M03 sample shell moved to `/preview`.
- Public CSRF, registration, login, logout, and `/me` endpoints. Registration creates the account, Inbox, and default preferences in one database operation. New and existing addresses receive the same acknowledgement without an automatic session.
- Argon2id password hashing, SHA-256 hashes of opaque session tokens, session rotation and revocation, 24-hour idle and seven-day absolute expiry, exact-origin and CSRF enforcement, and shared PostgreSQL rate limits.
- Profile preferences for display name, VI/EN language, and validated IANA timezone persist across sessions. The timezone affects calendar and automation behavior from M07 onward. [API and deployment configuration](api-foundations.md)

### Executed verification

Windows 11 and PowerShell with Node.js 24.11.0, npm 11.6.1, Next.js 16.4.6 with Webpack, and PostgreSQL 18 in Docker Desktop. Integration and browser tests each used a disposable PostgreSQL database. The Chromium matrix covered desktop, 768px tablet, and 360px mobile.

| Command                    | Result                                                                                                                                             |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run setup`            | Added local origin and a generated authentication secret. A repeat run preserved the configuration.                                                |
| `npm run check`            | ESLint, route types, TypeScript, handoff validation, OpenAPI drift, and formatting passed.                                                         |
| `npm run test:unit`        | 18 passed. Covers shared API contracts and bilingual runtime messages.                                                                             |
| `npm run test:integration` | 33 passed, including eight M04 tests for registration races, enumeration, session expiry and revocation, CSRF, rate limits, and profile ownership. |
| `npm run test:e2e`         | 30 passed, including six M04 flows for registration, sign-in, protected return, saved profile, logout, and sign-in in a fresh context.             |

The Argon2id baseline uses 19 MiB per derivation, two passes, one lane, a random 16-byte salt, and a 32-byte tag. After warm-up, eight local serial samples measured 35 ms median and 36 ms p95. Thirty-two samples in groups of four measured 56 ms median and 75 ms p95 with 74 MiB peak process RSS. The application permits four concurrent derivations per process. This benchmark covers the development host. [OWASP password storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)

For local review, use the [setup commands](../README.md#local-setup), then register, log in, and open **Settings** to change the language or timezone. Registration reports that the request was received. M05 adds account-access email, password recovery, and the remaining onboarding checks. [Traceability](pre-development/test-traceability.json) records partial AT-01/02/16/17 coverage. Owner UAT, screen-reader review, and hosted HTTPS verification remain pending.

## M05 — Password recovery and durable account email

Completed on 19 November 2026 in Asia/Saigon. Branch `codex/m05-password-recovery` starts at M04 commit `77d9407`. The code and evidence are in the milestone commit identified below.

```sh
git log -1 --format=%H --grep="^feat: deliver M05 password recovery and account email$"
```

- New and repeat registrations receive the same public acknowledgement. Vietnamese and English welcome, account-access, and reset emails use the saved account language. Account creation and token issuance commit with their encrypted mail jobs.
- Recovery uses 30-minute one-use tokens. Confirmation replaces the password, invalidates outstanding reset links, and revokes every session for the account in one transaction. The login path rechecks the verified password hash under the same owner lock.
- The independent dispatcher captures local mail, retries confirmed temporary failures, tracks uncertain acceptance, and clears terminal job payloads. [Worker and provider configuration](../workers/README.md)

### Executed verification

Windows 11 with PowerShell, Node.js 24.11.0, npm 11.6.1, Next.js 16.4.6 with Webpack, and PostgreSQL 18 in Docker Desktop. Tests used disposable PostgreSQL databases. Production Chromium ran at desktop, 768px tablet, and 360px mobile widths.

| Command                    | Result                                                                                                                                                                        |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run setup`            | Generated the local outbox key and preserved it on a repeat run.                                                                                                              |
| `npm run check`            | ESLint, route types, TypeScript, handoff validation, OpenAPI drift, and formatting passed.                                                                                    |
| `npm run test:unit`        | 18 passed.                                                                                                                                                                    |
| `npm run test:integration` | 40 passed, including seven M05 cases for queue durability, rollback, normalized recovery requests, token expiry, session revocation, retry exhaustion, and lease ambiguity.   |
| `npm run test:e2e`         | 36 passed, including six M05 recovery flows that opened links captured by the local worker, reset passwords, verified session revocation, and exercised the used-link screen. |

[AT-02](pre-development/test-traceability.json) has executable coverage across the [account integration suite](../tests/integration/account-onboarding.test.ts) and [browser recovery suite](../tests/e2e/account-recovery.spec.ts). Browser checks cover both languages, confirmation focus, horizontal overflow, reset URL cleanup, and the referrer policy. Real mailbox delivery and hosted HTTPS remain for M17. Full screen-reader review and owner UAT remain for M16 and M18.

For local review, run the [setup commands](../README.md#local-setup) and start `npm run mail:dispatch -- --watch`. Register, sign in, and request a reset using **Forgot password?** in a private window. Open the corresponding capture under `.local-mail/`. Use its link to reset the password, then sign in with the new password and check that the old session and reset link have expired.

## M06 — Inbox, personal lists, and basic task CRUD

Completed on 19 November 2026 in Asia/Saigon. Branch `codex/m06-task-lists` starts directly at M05 commit `9be72bc`. The code and evidence are in the milestone commit identified below.

```sh
git log -1 --format=%H --grep="^feat: deliver M06 Inbox and task lists$"
```

- Inbox supports title-only task creation with medium priority and to-do status. The task editor supports title, description, priority, status, list selection, and deletion. Existing dated tasks stay in Inbox.
- Personal list creation, rename, and deletion are owner-scoped. Inbox is protected in the UI, API, and database. Task and list deletion show counts that include descendants. A stale version refreshes the confirmation and requires another action.
- PostgreSQL checks versions inside the owner transaction. Task and list deletion run through a shared cancellation hook and commit the cascade and metadata-only audit together. [API contracts](api-foundations.md) [Physical schema](../database/schema.md)

### Executed verification

Windows with PowerShell, Node.js 24.11.0, npm 11.6.1, Next.js 16.4.6 with Webpack, and local PostgreSQL 18. Integration and browser tests used disposable PostgreSQL databases. Browser verification used desktop, 768px tablet, and 360px mobile Chromium.

`npm run db:migrate` applied one migration to the local development database. A repeat run applied zero.

| Command                    | Result                                                                                                                                              |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run check`            | ESLint, route types, TypeScript, traceability validation, OpenAPI drift, and formatting passed.                                                     |
| `npm run test:unit`        | 19 passed, including strict task create and patch contracts.                                                                                        |
| `npm run test:integration` | 49 passed, including nine M06 cases for ownership, defaults, edits, Inbox protection, precise cursors, descendant counts, and cascade rollback.     |
| `npm run test:e2e`         | 42 passed, including six M06 cases for task defaults, retained input, edit conflicts, focus, and committed list deletion in Vietnamese and English. |

[AT-03](pre-development/test-traceability.json) has executable coverage. The [integration suite](../tests/integration/task-lists.test.ts) and [browser suite](../tests/e2e/task-lists.spec.ts) also cover core AT-07 and portions of AT-01, AT-04, AT-16, and AT-17. Deadline editing starts in M07, subtask creation in M08, and automation cancellation and race verification in M11–M15. Full screen-reader review and owner UAT remain at M16 and M18.

For local review, run the [setup commands](../README.md#local-setup), including `npm run db:migrate`. Sign in, add a task from Inbox, create a list, and open the task to edit and move it. Return to the custom list, open **Delete list**, and review the task count before confirming. The app returns to Inbox after the deletion commits.

## M07 — Deadlines and timezones

Completed on 20 November 2026 in Asia/Saigon. Branch `codex/m07-deadlines-timezones` starts from fixes commit `332d5ee`. Locate the milestone commit with `git log -1 --format=%H --grep="^feat: deliver M07 deadlines and timezones$"`.

| Verification               | Result                                                                                                                                                                                                                                                                                     |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `npm run test:unit`        | 25 passed. Fixed fixtures cover gaps and overlaps in New York and Berlin, Vietnam midnight, a 23-hour day and a skipped calendar date. [Calendar tests](../tests/unit/calendar.test.ts)                                                                                                    |
| `npm run test:integration` | 55 passed on disposable PostgreSQL databases. Route tests verify validation, clearing, timezone changes, stale writes, revision increments and immutable occurrence boundaries. [Task API tests](../tests/integration/task-lists.test.ts)                                                  |
| `npm run test:e2e`         | Production Webpack build and 42 Chromium tests passed. Vietnamese and English Inbox rows became overdue across local midnight while open. Editors saved timed, date-only and cleared deadlines on desktop, 768px tablet and 360px mobile. [Browser tests](../tests/e2e/task-lists.spec.ts) |
| `npm run db:migrate`       | Applied one migration to the local development database. The integration suite also verified a fresh installation and a repeat migration.                                                                                                                                                  |
| `npm run check`            | ESLint, route types, TypeScript, handoff validation, OpenAPI drift and formatting passed.                                                                                                                                                                                                  |

To review, open a task in Inbox and give it a due date. Add a time, save, then change the profile timezone. The row shows its recorded zone. Clear its time to make it due through the end of the selected day in the new profile zone. [Deadline API](api-foundations.md#deadlines)

Automated coverage includes the deadline portions of AT-04 and scenarios UAT-04/24. M14 covers reminder selection, cancellation and dispatch. Owner UAT remains scheduled for M18.

## M08 — Subtask integrity and atomic lifecycle changes

Completed on 20 November 2026 in Asia/Saigon. Branch `codex/m08-subtasks` starts from M07 commit `88471f4`. Locate the milestone commit with `git log -1 --format=%H --grep="^feat: deliver M08 subtask hierarchy$"`.

The editor can create and open nested subtasks in Vietnamese and English. It loads direct children in pages, supports completing or reopening a child, and shows the effect of completing, reopening, moving, or deleting a task with descendants. The API additionally supports reparenting and detaching a subtree. PostgreSQL retains the composite owner/list constraints and updates membership versions during hierarchy changes. [API contracts](api-foundations.md#personal-lists-and-tasks)

| Verification               | Result                                                                                                                                                                                                                                                          |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run check`            | ESLint, route types, TypeScript, handoff validation, OpenAPI drift, and formatting passed.                                                                                                                                                                      |
| `npm run test:unit`        | 25 passed, including OpenAPI route coverage and signed cursor validation.                                                                                                                                                                                       |
| `npm run test:integration` | 61 passed on disposable PostgreSQL databases. Six hierarchy cases cover bounded pages, ownership, nested edits and deletes, completion timestamps, rollback, and concurrent writes. [Integration tests](../tests/integration/task-hierarchy.test.ts)            |
| `npm run test:e2e`         | Production Webpack build and 48 Chromium tests passed. Six hierarchy cases cover navigation, paging, completion, reopen, and keyboard focus in both languages at desktop, 768px tablet, and 360px mobile widths. [Browser tests](../tests/e2e/subtasks.spec.ts) |
| `npm run db:migrate`       | Applied the subtask pagination index to the local development database. The integration suite verified a fresh installation and a repeat migration.                                                                                                             |

To review, open a task in Inbox, add a subtask, then open it and add a grandchild. Complete the grandchild and check that its ancestors stay active. Reopen the grandchild, complete its root from the editor, then reopen the root and check that the descendants stay completed. Move the root to another list and check the full subtree moves with it.

Automated checks cover core AT-05/06 behavior and the UAT-07/08 scenarios. The failure-injection test verifies that the cancellation hook shares the transaction. M12 covers recurrence cloning, M14 covers live reminder cancellation, and M15 covers digest exclusion. Owner UAT remains scheduled for M18. [Traceability](pre-development/test-traceability.json)

## M09 — Planning and discovery views

Completed on 20 November 2026 in Asia/Saigon. Branch `codex/m09-planning-discovery` starts from M08 commit `70d3bc5`. Locate the milestone commit with `git log -1 --format=%H --grep="^feat: deliver M09 planning and discovery views$"`.

Today, Upcoming, and Completed aggregate across owned lists. Dated tasks still appear in Inbox when they belong to it. Search and filters are reflected in the view URL, and Load more uses a signed cursor bound to that query. The first page provides the matching count. Filters survive retries and reloads. Quick add in Today and Upcoming creates a title-only task in Inbox. [API behavior](api-foundations.md#planning-and-discovery)

| Verification               | Result                                                                                                                                                                                                                                                                                  |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run check`            | ESLint, route types, TypeScript, handoff validation, OpenAPI drift, and formatting passed.                                                                                                                                                                                              |
| `npm run test:unit`        | 25 passed, including cursor signing and contract generation.                                                                                                                                                                                                                            |
| `npm run test:integration` | 64 passed on disposable PostgreSQL databases. M09 covers owner isolation, Vietnam midnight and New York's local date, literal search, combined filters, and every sort direction with nulls and microsecond ties. [Integration tests](../tests/integration/task-planning.test.ts)       |
| `npm run test:e2e`         | Production Webpack build and 60 Chromium tests passed. Twelve M09 cases cover planning, completion and reopen, stale and expired links, filters, paging, and retry in Vietnamese and English on desktop, 768px tablet, and 360px mobile. [Browser tests](../tests/e2e/planning.spec.ts) |

To review, add dates to tasks in Inbox and a personal list. Open Today, narrow the results to one list, and copy the URL to reopen the same query. Complete a task from Today, open Completed, and reopen it. A task with children displays a completion confirmation before changing its subtree.

Automated checks cover AT-08, AT-09, and the UAT-21 scenario. Owner UAT remains scheduled for M18. [Traceability](pre-development/test-traceability.json)

## M10 — Dashboard and personal settings

Completed on 22 November 2026 in Asia/Saigon. Branch `codex/m10-dashboard-settings` starts from M09 commit `e15c2f7`. Locate the milestone commit with `git log -1 --format=%H --grep="^feat: deliver M10 dashboard and personal settings$"`.

The dashboard shows active, completed, and overdue counts across Inbox and personal lists, including subtasks. It shares task filters and uses the same deadline boundary rules. A fresh request recalculates counts after changes to tasks or the profile timezone. Filters live in the URL, empty scopes show three zeros, and a failed load offers retry. [API behavior](api-foundations.md#planning-and-discovery)

The language shortcut opens the language field in the profile form. The saved locale applies to the workspace and document language. The timezone help describes the behavior available in this milestone. The account-to-planning review found an M09 sign-in redirect defect: direct planning links returned to Inbox. M10 preserves the requested planning page, with a regression assertion for Today.

| Verification               | Result                                                                                                                                                                                                                                                                   |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `npm run check`            | ESLint, route types, TypeScript, handoff validation, OpenAPI drift, and formatting passed.                                                                                                                                                                               |
| `npm run test:unit`        | 25 passed, including the dashboard route in the generated OpenAPI contract.                                                                                                                                                                                              |
| `npm run test:integration` | 66 passed on disposable PostgreSQL databases, including comparisons with filtered task results, two-owner isolation, subtree mutations, and exact deadline boundaries. [Integration tests](../tests/integration/dashboard.test.ts)                                       |
| `npm run test:e2e`         | Production Webpack build and 66 Chromium tests passed. The six M10 cases covered the full capture-to-dashboard flow and profile persistence in Vietnamese and English at desktop, 768px tablet, and 360px mobile widths. [Browser tests](../tests/e2e/dashboard.spec.ts) |

To review, open Dashboard with an empty account, capture a task in Inbox, then move it to a personal list and give it a past deadline. Filter Dashboard to that list and check the counts after completion and deletion. In Settings, change your display name, timezone, and language, then reload and sign back in. The owner UAT and screen-reader review remain scheduled for M18 and M16 respectively. [AT-10 traceability](pre-development/test-traceability.json)

## M11 — Durable worker and cancellation

Completed on 22 November 2026 in Asia/Saigon. Branch `codex/m11-durable-worker` starts from M10 commit `c68d613`. Locate the milestone commit with `git log -1 --format=%H --grep="^feat: deliver M11 durable worker$"`.

The Node worker runs independently of the web process and dispatches account mail through the existing capture adapter. PostgreSQL now stores recurrence templates and slot reservations, revisioned jobs, encrypted subscription fields, per-device outcomes, and in-app notifications. Concurrent generation and delivery use owner locks, renewable leases, and live eligibility checks. Task and list deletion remove dependent automation in the same transaction. A durable handoff guard preserves deletion safety after loss of a pinned session. [Physical schema](../database/schema.md), [worker spike](m11-worker-spike.md)

| Verification               | Result                                                                                                                                                                                                                                                                         |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `npm run check`            | Lint, route types, TypeScript, handoff references, OpenAPI drift, and formatting passed.                                                                                                                                                                                       |
| `npm run test:unit`        | 25 passed.                                                                                                                                                                                                                                                                     |
| `npm run test:integration` | 86 passed on disposable PostgreSQL 18 databases, including 19 worker assertions and an M10-to-M11 upgrade that preserved existing tasks and settings. [Worker tests](../tests/integration/durable-worker.test.ts), [migration tests](../tests/integration/foundations.test.ts) |
| `npm run test:e2e`         | Production Webpack build and 66 Chromium tests passed. Six account recovery cases exercised the new worker and local capture path in Vietnamese and English across all three viewport sizes. [Browser tests](../tests/e2e/account-recovery.spec.ts)                            |

`npm run db:migrate` applied one migration to the loopback development database.

The protocol covers portions of AT-07 and AT-15 with synthetic recurrence and notification handlers. If a worker crashes with a committed handoff outstanding, the affected writes wait for operator recovery and the delivery is recorded as unknown. Weekly and monthly recurrence, push reminders, and Daily Summary get product-flow coverage in M12–M16. M17 verifies external providers. [Traceability](pre-development/test-traceability.json), [worker commands and recovery](../workers/README.md)

## M12 — Weekly recurrence and occurrence lifecycle

Completed on 22 November 2026 in Asia/Saigon. Branch `codex/m12-weekly-recurrence` starts from M11 commit `6f3d65c`. Locate the milestone commit with `git log -1 --format=%H --grep="^feat: deliver M12 weekly recurrence$"`.

The workspace creates weekly series and previews the next five scheduled dates. The series uses a saved timezone and the Monday anchor of the start week. The first task and a fresh copy of its subtask tree commit with the series. The worker follows each occurrence's original due boundary and recovers missed dates in batches of at most 100. A deleted occurrence's date stays reserved. [OpenAPI contract](openapi.json), [worker commands](../workers/README.md)

Series edits apply after the last reserved date and preserve generated tasks. Changing the due time or weekly rule advances the schedule revision. The creation dialog defaults to the profile timezone, which can be changed before saving. Series timezone, start date, list, and frequency are fixed after creation. Occurrences remain root tasks in the series list. Series deletion keeps past instances, and list deletion removes the full history.

| Verification               | Result                                                                                                                              |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `npm run check`            | Lint, route types, TypeScript, handoff validation, OpenAPI drift, and formatting passed.                                            |
| `npm run test:unit`        | 30 passed, including the three published weekly interval fixtures, year boundaries, and strict request validation.                  |
| `npm run test:integration` | 92 passed on disposable PostgreSQL databases. Six M12 cases exercised generation, rollback, revisions, and deletion.                |
| `npm run test:e2e`         | Production Webpack build and 72 Chromium tests passed, including all six VI/EN recurrence cases across desktop, tablet, and mobile. |
| `npm run db:migrate`       | Applied one migration to the loopback development database.                                                                         |

To review, choose **Add recurring task** from Inbox or a list, select a matching date and weekdays, and check the preview for an interval of one, two, or three weeks. Open the first occurrence and use **Edit recurring series** to change the template. Return to the occurrence and confirm its title is unchanged. Use the two deletion actions to verify their different effects. Series controls in the workspace are accessed through an occurrence. When the last visible occurrence is deleted, the API can still manage the active series by its ID.

Automated verification covers AT-13, weekly AT-15, parts of AT-06/07, and UAT-12/13/14/19/26 scenarios. Owner UAT remains scheduled for M18. Monthly recurrence and its missing-day policy follow in M13. [Traceability](pre-development/test-traceability.json), [calendar tests](../tests/unit/weekly-recurrence.test.ts), [database tests](../tests/integration/recurrence-generation.test.ts), [browser tests](../tests/e2e/recurrence.spec.ts)

## M13 — Monthly recurrence and missing-day policy

Completed on 22 November 2026 in Asia/Saigon. Branch `codex/m13-monthly-recurrence` starts from M12 commit `0ce5d31`. Locate the milestone commit with `git log -1 --format=%H --grep="^feat: deliver M13 monthly recurrence$"`.

The recurring task editor supports up to 31 selected month days. Saving with day 29, 30, or 31 requires an explicit missing-day policy. Cancelling the dialog retains the editor draft. Changing the selected days clears any earlier confirmation. The preview uses the same calendar as the worker. In February 2027, selecting 29, 30, and 31 with the last-day policy produces a single occurrence on February 28. [API contract](openapi.json)

Monthly and weekly rules share the same queue, batch limit, series revisions, and slot ledger. A monthly policy change applies after the last reserved date. The start date and frequency remain fixed after creation. [Database schema](../database/schema.md), [worker commands](../workers/README.md)

| Verification               | Result                                                                                                                                                                                          |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run check`            | Lint, route types, TypeScript, handoff validation, OpenAPI drift, and formatting passed.                                                                                                        |
| `npm run test:unit`        | 35 passed. Calendar tests cover every month in a leap year and a non-leap year, collisions, and policy validation.                                                                              |
| `npm run test:integration` | 95 passed on disposable PostgreSQL databases. Monthly tests cover February 2027, shared worker generation, reservation retention, and stale revisions.                                          |
| `npm run test:e2e`         | Production Webpack build and 78 Chromium tests passed. Six new cases cover both languages across desktop, tablet, and mobile, including cancellation, reconfirmation, and direct API rejection. |
| `npm run db:migrate`       | Applied one migration to the loopback development database.                                                                                                                                     |

To review, open **Add recurring task**, choose **Monthly**, select 29, 30, and 31, and use 28 February 2027 as the start. Open the policy dialog and cancel once to verify the draft stays open. Choose **Use the last day of the month** to preview one February date. After saving, edit the series and change the day selection to see the confirmation again.

Automated checks cover AT-14 and the UAT-15–19 scenarios. Owner UAT remains scheduled for M18. [Traceability](pre-development/test-traceability.json), [calendar tests](../tests/unit/monthly-recurrence.test.ts), [database tests](../tests/integration/recurrence-generation.test.ts), [browser tests](../tests/e2e/recurrence.spec.ts)

## M14 — Deadline reminders and browser push

Completed on 22 November 2026 in Asia/Saigon. Branch `codex/m14-deadline-reminders` starts from M13 commit `66e7a98`. Locate the milestone commit with `git log -1 --format=%H --grep="^feat: deliver M14 deadline reminders and browser push$"`.

Timed tasks, subtasks, and recurring templates accept at-due and five lead-time options. The planner skips past fire times. Clearing a deadline clears its selections, and changing timing or offsets replaces the old revision. Completion cancels work in the same transaction for the selected task and its descendants. Reopening replans the selected task. [API contract](openapi.json), [database schema](../database/schema.md)

Settings requests permission only after consent. The app stores device credentials in versioned authenticated ciphertext and erases it when the device is revoked. The worker records individual device outcomes, rejects unsafe endpoints and redirects, and sends the task title, localized due time, and authenticated task link. [Worker configuration and rotation](../workers/README.md#deadline-push)

The closed-tab Chromium test used a synthetic push through the browser's service-worker protocol. After closing the app tab, it observed the notification, exercised the click handler, and verified the task link preserves its destination through sign-in. Local live delivery requires Web Push credentials. Live provider and supported-device checks remain in M17.

| Verification               | Result                                                                                                                                                   |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run check`            | Lint, route types, TypeScript, handoff validation, OpenAPI drift, and formatting passed.                                                                 |
| `npm run test:unit`        | 38 passed, including endpoint restrictions, ciphertext integrity, and HTTPS redirect rejection.                                                          |
| `npm run test:integration` | 103 passed on disposable PostgreSQL databases. Eight M14 cases covered rescheduling, rollback, expiry, device outcomes, key rotation, and handoff races. |
| `npm run test:e2e`         | Production Webpack build and 94 Chromium tests passed. Two viewport variants of the desktop closed-tab case were skipped.                                |
| `npm run db:migrate`       | Applied one migration to the loopback development database.                                                                                              |

To review, open a task, enter a date and time, and select the 30-minute, 1-hour, and 2-hour options. Save, reopen the task, and clear its time to confirm the offsets are removed. With Web Push configured, open **Settings**, opt in on the current device, and use **Disable notifications on this device** to revoke it.

Automated coverage maps to AT-04, AT-06, AT-12, the reminder portions of AT-05/07, and the UAT-05/06/11/25 scenarios. M15 covers digest exclusion for completed tasks. Owner UAT remains scheduled for M18. [Traceability](pre-development/test-traceability.json), [transport tests](../tests/unit/push.test.ts), [database tests](../tests/integration/reminder-jobs.test.ts), [browser tests](../tests/e2e/reminders.spec.ts)

## M15 — Daily Summary and in-app notifications

Completed on 23 November 2026 in Asia/Saigon. Branch `codex/m15-daily-summary` starts from M14 merge commit `216ad35`. Locate the milestone commit with `git log -1 --format=%H --grep="^feat: deliver M15 daily summary and notifications$"`.

The worker plans one job per owner and local date, assembles unfinished tasks at dispatch, and skips historical dates after downtime. The notification center shows a five-task preview and total for Today and tomorrow through Sunday, with paginated views and a persistent read state. Completed or deleted tasks drop out of saved summaries. In-app delivery defaults to 06:00 local independently of browser permission. Separate opt-in controls summary push to subscribed devices.

| Command                              | Result on Windows, Node 24.11.0, PostgreSQL 18                                                                                                |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run check`                      | Passed lint, type generation, typechecking, handoff, OpenAPI, and formatting checks.                                                          |
| `npm run test:unit`                  | 40 passed, including Sunday, local midnight, and DST calendar cases.                                                                          |
| `npm run test:integration`           | 107 passed on disposable databases. Four M15 cases covered settings, ownership, previews, completion, deletion, recovery, and device retries. |
| `npm run test:e2e -- --reporter=dot` | Production build succeeded, 100 browser checks passed, and 2 desktop-only push variants were skipped.                                         |

To review, open **Notifications** from the workspace and open notification settings. Verify the displayed timezone and 06:00 default, change the time, and save. With the worker running, open the current summary after its scheduled time, expand a group with more than five tasks, and mark it read. The browser tests denied push permission and the integration tests used a fake push adapter. M17 verifies real provider and device delivery, and M18 records owner UAT. [Traceability](pre-development/test-traceability.json), [worker guide](../workers/README.md#daily-summary)

## M16 — Release verification

Completed on 23 November 2026 on `codex/m16-release-verification` from M15 commit `77daa88`. The owner deferred native Safari support and its manual VoiceOver checks. The [M16 results](m16-release-verification.md) record ownership, worker reliability, accessibility, browser, and performance checks and the deferred Safari scope.

## M17 — Deployment candidate and operational recovery

Local preparation completed on 24 November 2026 in Asia/Saigon on `codex/m17-deployment-candidate` from M16 commit `c981daf`. Live staging provisioning, real mailbox receipt, and live device push verification remain pending owner service selection, credentials, and deployment authorization. [M17 deployment and operations runbook](m17-deployment-operations.md)

Added liveness (`/api/health`) and readiness (`/api/ready`) endpoints, a production HTTPS transactional email adapter (`MAIL_PROVIDER=resend` in [provider.ts](../src/server/mail/provider.ts)), container packaging ([Dockerfile](../Dockerfile), [compose.production.yaml](../compose.production.yaml)), a release verification workflow ([release.yml](../.github/workflows/release.yml)), post-deploy smoke checks (`npm run smoke:deploy`), operator queue/handoff inspection (`npm run ops:status`), and an automated fresh-migration backup/restore drill (`npm run ops:restore-drill`).

| Verification                             | Result on Windows, Node 24.11.0, PostgreSQL 18                                                                                                                                                   |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `npm run check`                          | Passed lint, route types, TypeScript, handoff validation, OpenAPI consistency, and formatting.                                                                                                   |
| `npm run test:unit`                      | 43 passed (8 suites), including the production HTTPS mail provider adapter tests ([mail-provider.test.ts](../tests/unit/mail-provider.test.ts)).                                                 |
| `npm run test:integration`               | 110 passed across 12 suites on disposable PostgreSQL 18 databases.                                                                                                                               |
| `npm run ops:restore-drill`              | Passed: 11 fresh migrations (126 ms), `pg_dump` 77,577 bytes (179 ms), empty DB `psql` restore (370 ms), worker lease recovery (81 ms), zero resurrection of deleted list.                       |
| `npm run build` + `npm run smoke:deploy` | Passed all 6 post-deploy checks against local production server (`/api/health`, `/api/ready`, CSRF cookie attributes, `/api/v1/me` 401, `/app/today` login redirect, `/push-worker.js` headers). |

## M18 — Owner UAT and release preparation

Prepared on 24 November 2026 in Asia/Saigon on `codex/m18-owner-uat-release` from M17 commit `057e446`. Owner UAT sign-off, live external provider confirmation, and production release authorization remain pending before marking MVP v1 complete.

Added an idempotent, secret-free UAT fixture seeder (`npm run uat:seed` in [scripts/seed-uat.ts](../scripts/seed-uat.ts)), an integration test verifying the seeder on disposable PostgreSQL ([uat-seed.test.ts](../tests/integration/uat-seed.test.ts)), the complete [Owner UAT Execution Guide (UAT-01–26 + AT-02/05/08/10)](m18-owner-uat-checklist.md), and the [MVP v1.0.0 Release Notes & Handover Package](m18-release-notes.md).

| Verification               | Result on Windows, Node 24.11.0, PostgreSQL 18                                                        |
| -------------------------- | ----------------------------------------------------------------------------------------------------- |
| `npm run check`            | Passed lint, route types, TypeScript, handoff validation, OpenAPI consistency, and formatting.        |
| `npm run test:unit`        | 43 passed (8 suites).                                                                                 |
| `npm run test:integration` | 111 passed across 13 suites on disposable PostgreSQL 18 databases, including the M18 UAT seeder test. |
