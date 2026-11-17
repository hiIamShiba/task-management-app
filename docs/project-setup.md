# Project setup and requirements review

Reviewed all nine planning documents on 17 November 2026. The initial workspace contained only those documents, with no source, dependency manifest, environment files, or Git repository.

## Setup scope

This change prepares the framework, local database service, environment template, formatting, linting, strict type checking, unit-test configuration, browser smoke checks, and CI. The homepage is a technical placeholder. Authentication, task behavior, schema, migrations, scheduler, notifications, and product UI are not implemented.

Confirmed product decisions remain unchanged. The planning index and roadmap checklist now have targeted handoff-status updates; the [pre-development package](pre-development/README.md) supplies reviewable engineering/UX/QA drafts. Setup choices below are engineering defaults for this checkout; they do not convert product proposals into customer-approved requirements.

## Technical choices

| Choice                                       | Reason and boundary                                                                                                                                              |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Node.js 24.x and npm 11                      | Match the installed runtime; use the lockfile for repeatable installs.                                                                                           |
| Next.js App Router, React, strict TypeScript | One language for the responsive client and REST route adapters; keep business logic out of route handlers and components.                                        |
| PostgreSQL 18 through Docker Compose         | Transactions, relational integrity, calendar data, and uniqueness constraints fit the logical model. This selects a local engine, not a finalized schema or ORM. |
| Tailwind CSS v4 with PostCSS                 | Utility styling is available for future UI work; shared shell defaults live in the CSS base layer. No product design system is selected yet.                     |
| ESLint and Prettier                          | Separate correctness checks from consistent formatting; leave the planning baseline untouched.                                                                   |
| Vitest and Playwright                        | Calendar/service unit tests later; production browser smoke checks now, including 360px width.                                                                   |
| Independent worker boundary                  | Recurrence and notification execution must survive closed tabs and web request lifecycles. No queue vendor or worker library is selected yet.                    |

Package versions are recorded exactly in `package.json` and `package-lock.json`. Reference documentation: [Next.js installation](https://nextjs.org/docs/app/getting-started/installation), [Next.js CLI](https://nextjs.org/docs/app/api-reference/cli/next), and [the official PostgreSQL image](https://hub.docker.com/_/postgres). PostgreSQL 18 mounts its persistent volume at `/var/lib/postgresql`.

ESLint stays on 9.x because the React, import, and accessibility plugins in the current Next.js preset do not declare ESLint 10 support. TypeScript stays on 5.9 because the current TypeScript ESLint parser requires a version below 6.1. Revisit both with the framework preset rather than forcing incompatible peer dependencies.

## Confirmed requirements carried forward

- Authentication and per-user data isolation are required; guest mode and team features are outside v1.
- Task due dates are optional; due times require dates. Complete-parent cascades to descendants.
- Deleting a list removes its tasks and recurring series and prevents stale jobs from generating tasks or sending reminders after deletion commits.
- Daily digest defaults to 06:00 local, is configurable, and includes Today and This Week ordered by priority.
- Deadline reminders require a due time. Weekly recurrence supports multiple weekdays and 1/2/3-week intervals; monthly recurrence supports multiple days.
- Recurrence advances after the previous scheduled due point, independently of completion. Days 29/30/31 require an explicit skip-month or last-day choice.
- Vietnamese, English, reminders, and recurrence all belong to v1. The roadmap increments do not defer them to v1.1.

## Original findings and accepted resolution

The owner, acting as PO/PM, approved D-01..D-11 and W-01..W-07 on 17 November 2026. [The approval record](pre-development/approval-record.md) resolves the product/UX questions listed below; this table preserves the original review findings. Codex owns engineering implementation/validation. Source drafts and the roadmap checklist are reconciled; no external tech-lead or team-capacity approval is required from the owner.

| Topic              | Finding and required decision                                                                                                                                                                                                                          | Source                                                                  |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------- |
| Readiness/sign-off | The original roadmap checked technical sign-off as complete despite open technical choices and no linked evidence. The checklist is corrected and a reviewable technical design is now prepared; actual sign-off remains pending.                      | `00_README`, `05_Data_Model`, `06_API_Contract`, `08_Roadmap_Decisions` |
| Authentication     | Login is confirmed. Registration, password reset, verification, session transport, and password policy remain open. Registration/reset endpoints are missing from the draft API.                                                                       | FR-AUTH-01/02, US-02, API section 2                                     |
| Inbox              | The SRS describes the system default list, but the UX table calls Inbox “unscheduled tasks.” Decide whether it means membership or absence of a due date; these produce different results.                                                             | BR-TASK-07, UX section 11                                               |
| Deletion           | Decide occurrence versus series deletion, retention of past instances, and physical deletion versus tombstones. Define a transactional protocol shared by API and worker.                                                                              | BR-DEL-01..04, BR-REC-12, UAT-20                                        |
| Recurrence         | Confirm weekly anchor, initial dates that do not match selected days, same-day monthly collisions, subtasks/templates, future edits, and downtime catch-up bounds.                                                                                     | BR-REC-06..13, UAT-12..20/26                                            |
| Time semantics     | Confirm date-only expiry, due timezone versus current user timezone, timezone changes, and DST gap/overlap policy before choosing calendar tooling.                                                                                                    | BR-TASK-05, BR-TIME-01..04, UAT-24                                      |
| Notifications      | Confirm transport, permission fallback, enablement defaults, offset multiplicity, week boundaries, stale reminders, and dispatch retry semantics. A database idempotency key alone cannot guarantee exactly-once delivery to an external push service. | BR-NOT-01..10, test plan section 4                                      |
| UX and language    | Approved wireframes and bilingual content are still unchecked. Key all product text, errors, empty states, and notification payloads when that work begins.                                                                                            | UX section 12, roadmap section 6                                        |
| API details        | Finalize error localization, concurrency/conflict strategy, pagination, enum values, and OpenAPI before clients depend on them.                                                                                                                        | API sections 1/5/7                                                      |

These are scoped refinement items, not reasons to change confirmed functionality. Product acceptance and release sign-off remain with the responsible stakeholders.

## Implementation sequence after setup

1. Resolve the relevant open design items and agree acceptance criteria/API for the first slice.
2. Finalize database migration tooling, ownership constraints, authentication/session design, and server-only boundaries.
3. Deliver Increment A: authentication, isolation, Inbox/lists, CRUD, cascade completion, and the VI/EN framework.
4. Deliver planning views and due/timezone semantics before scheduler work.
5. Implement durable recurrence and notifications with transaction, concurrency, deletion, retry, and fixed-clock tests.
6. Complete bilingual/accessibility QA, the P0 UAT matrix, and release operations.

No P0 business scenario is claimed complete by the setup smoke tests. CI will need PostgreSQL integration services and ownership/concurrency tests when those features exist. Hosting, production secrets, mail/push providers, monitoring, and release automation remain future technical decisions.

## Setup verification

The current baseline is [M02 evidence, 18 November 2026](implementation-evidence.md): clean install, checks, API/environment unit tests, real isolated PostgreSQL integration tests, and Webpack production smoke tests pass with normal host permissions. [Physical schema](../database/schema.md) and [API foundations](api-foundations.md) supersede setup-only proposals for the delivered subset. Hosted CI has no remote; full story/UAT suites remain pending. Turbopack's previously recorded host limitation remains unchanged.

The following is the **historical initial setup verification on 17 November 2026**, not the latest result. It was verified locally on Windows with Node.js 24.11.0 and npm 11.6.1:

- Clean `npm ci` completed; npm reported zero known vulnerabilities.
- `npm run check` passed lint, route type generation, TypeScript, and formatting checks.
- `npm run test:e2e` built the production app and passed both desktop and 360px mobile Chromium smoke checks.
- `npm run test:unit` loaded successfully with no test files, as expected at this stage.
- PostgreSQL started healthy on localhost:5433 and accepted a query against the development database. No application tables were created.
- `npm run setup` preserved the existing environment file on a second run. Git ignores the environment, installed dependencies, build output, and browser test output.

Git was initialized on `main` without a commit or remote. This Windows directory is owned by Administrators; an exact-path `safe.directory` entry was added to the current user's Git configuration so normal Git commands work. The database remains running for development; the smoke-test web server is stopped.
