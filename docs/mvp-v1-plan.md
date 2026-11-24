# MVP v1 implementation plan

Prepared on **17 November 2026 (Asia/Saigon)** for the project owner as PO/PM and Codex as engineer. Updated on **24 November 2026**. **M00–M16 are complete** (native Safari support and VoiceOver verification deferred). **M17 local deployment preparation/restore drill and M18 UAT/release handover preparation are complete**; live staging/provider verification, owner UAT sign-off, and production release authorization remain pending before marking MVP v1 complete.

## Baseline and authority

The pre-development and setup snapshot is commit **`7b80b2edbfb6162ca31e4eb6925f3a312a055058`**, `chore: complete pre-development and project setup`. It includes the approved product/UX documents, engineering design, QA mapping, framework scaffold, local database configuration, and CI configuration.

Read behavior in this order: [SRS](planning-documentation/02_SRS_Business_Rules.md), [accepted D-01–D-11 decisions](pre-development/decision-register.md), and [approval record](pre-development/approval-record.md), with confirmed DEC-01–10 preserved. Use [W-01–W-07](pre-development/ux-wireframes.md) for interactions, [technical design](pre-development/technical-design.md) for implementation direction, and [acceptance traceability](pre-development/test-traceability.json) for planned assertions. Historical proposed labels do not reopen accepted defaults. API/model mechanisms can be refined by Codex while preserving the accepted behavior.

This plan expands the [delivery increments](pre-development/delivery-plan.md); it does not change product scope. All **16 P0 stories plus the P1 dashboard story** are planned for v1. **Recurrence, reminders, browser push with in-app fallback, and full Vietnamese/English support remain v1 requirements.** Guest mode, teams/projects, assignees, collaboration, uploads, external integrations, advanced analytics, and AI assistance remain out of scope.

Current verification covers bilingual accounts, personal lists, task editing, nested subtasks, planning views, task discovery, and the dashboard in Chromium. PostgreSQL tests cover ownership, hierarchy integrity, local dates, signed pagination, and scoped counts. **US-02 onboarding and recovery**, **US-03 task creation**, **US-08 planning views**, **US-09 discovery**, and **US-10 dashboard** have executable acceptance coverage. M17 verifies external provider delivery. [Implementation evidence](implementation-evidence.md)

## Delivery rules

- Codex implements, tests, records evidence, and maintains documentation. The owner reviews working milestones, decides service costs/accounts when needed, and performs UAT/release acceptance. Existing product approvals do not need repeating.
- Start each milestone on one new branch created directly from the preceding milestone branch.
- Each milestone ends with a reviewable result, relevant automated checks, an updated traceability record, known limitations, and a separate commit. Owner review can be asynchronous; routine implementation does not acquire a new approval gate.
- Build translations, responsive behavior, ownership checks, loading/empty/error states, and accessibility into each feature. M16 verifies the whole product rather than introducing these late.
- Extend runtime validators and OpenAPI alongside each endpoint. Keep route handlers thin and reuse server-only services in web and worker processes.
- Mark a story implemented only when all its acceptance assertions have executable coverage. Record passing command, revision, environment, and remaining manual checks separately; file existence is not a pass result. A milestone can finish its portion of a story whose final assertions depend on a later milestone.
- No calendar release date or staffed sprint capacity is assumed. Size below is relative engineering complexity: S = contained change, M = several related components, L = substantial integration or race/security work. Split an L milestone further if evidence warrants it; do not remove acceptance criteria to finish it.
- Foundation increments are internal checkpoints. MVP v1 is complete only after M18. Product behavior changes go through the baseline change process; engineering choices and failed spikes are resolved by Codex.

## Milestone sequence

Dependencies below are prerequisites for accepting a milestone. Execute the milestones in order, continuing with M17.

| ID  | Milestone / reviewable result                                    | Depends on         | Increment          | Size                                                 |
| --- | ---------------------------------------------------------------- | ------------------ | ------------------ | ---------------------------------------------------- |
| M00 | Approved preparation and setup committed                         | —                  | Preparation        | Complete                                             |
| M01 | Reproducible production build and smoke tests                    | M00                | Foundation         | Complete                                             |
| M02 | Database, API, ownership, and test foundations                   | M01                | A                  | Complete                                             |
| M03 | Bilingual responsive application shell                           | M02                | A                  | Complete                                             |
| M04 | Registration, login, sessions, and protected routes              | M02, M03           | A                  | Complete                                             |
| M05 | Password recovery and durable account email                      | M04                | A                  | Complete                                             |
| M06 | Inbox, custom lists, and basic task CRUD                         | M04                | A                  | Complete                                             |
| M07 | Deadline/calendar adapter and timezone settings                  | M03, M06           | A/B                | Complete                                             |
| M08 | Subtasks, transactional completion, and subtree moves            | M06, M07           | A                  | Complete                                             |
| M09 | Planning views, search, filters, sort, and pagination            | M07, M08           | B                  | Complete                                             |
| M10 | Dashboard and coherent personal settings                         | M05, M09           | B                  | Complete                                             |
| M11 | Durable worker and cancellation/concurrency proof                | M05, M08, M09      | Automation spike/C | Complete                                             |
| M12 | Weekly recurring series and independent occurrences              | M07, M08, M11      | C                  | Complete                                             |
| M13 | Monthly recurrence and required policy modal                     | M12                | C                  | Complete                                             |
| M14 | Deadline reminders and browser push                              | M07, M11, M13      | C                  | Complete                                             |
| M15 | Daily Summary and in-app notification center                     | M09, M11, M14      | C                  | Complete                                             |
| M16 | Complete security, reliability, UX, and performance verification | M10, M13, M14, M15 | D                  | Complete                                             |
| M17 | Deployment candidate and operational recovery                    | M16                | D                  | Local prep complete (staging pending owner auth)     |
| M18 | Owner UAT, release acceptance, and MVP v1 release                | M17                | D                  | UAT/release prep complete (owner UAT & auth pending) |

The critical path is reliable build → persistence/auth/core tasks → verified time semantics and deletion → worker protocol → recurrence/reminders/digest → system verification → operational candidate → UAT/release. M07 proves calendar behavior before automation; M11 proves dispatch/deletion behavior before automation acceptance.

## Milestone work packages and exit gates

### M00 — Finish preparation and setup

Completed by baseline commit `7b80b2e`. Approved defaults, wireframes, content baseline, traceability, runtime scaffold, local database setup, and verification configuration are preserved. Product functionality remains unimplemented. The current build regression is explicitly assigned to M01.

### M01 — Restore a reproducible verification baseline

Completed on 18 November 2026; see [M01 evidence](implementation-evidence.md). The work package and exit gate below are retained for traceability.

- Reproduce and isolate the Turbopack CSS subprocess failure; distinguish application configuration, dependency/runtime, and execution-environment causes. Make the smallest supported correction and document any environment prerequisite.
- Verify the pinned install, environment setup, production build/start, desktop and 360px smoke checks, and PostgreSQL connectivity. Preserve ignored secrets and generated files.
- Update setup verification with current results and the exact commands/environment. Keep original planning files' intentional Markdown formatting intact.

**Exit:** a fresh dependency install, `npm run check`, the configured unit runner, and `npm run test:e2e` succeed in the documented supported environment. CI configuration uses that procedure; record hosted CI results when a remote is available. Empty unit coverage remains explicitly identified.

### M02 — Establish persistence, API contracts, and meaningful test infrastructure

Completed on 18 November 2026; see [M02 evidence](implementation-evidence.md). Hosted CI execution is pending a configured remote; its PostgreSQL service/integration command is configured and the same command passes locally. The work package/gate below is retained for traceability.

- Add `pg`, versioned SQL migrations, environment validation, restricted runtime/migration roles, connection lifecycle, parameterized repositories, and server-only service boundaries. Check dependency compatibility when implementing.
- Deliver initial user/session/list/task/preference/audit/rate-limit migrations. Enforce owned composite foreign keys, one protected Inbox per user, title/status/deadline consistency, and version fields. Add automation tables incrementally in M11–M15 rather than pretending they already exist.
- Implement shared owner-lock and transaction helpers with deterministic lock ordering, request IDs, bounded JSON parsing, keyed errors, no-store user responses, runtime validation, and OpenAPI generation/checking.
- Establish ETag/If-Match handling: missing precondition 428, stale version 409, consistent missing/other-owner 404. Define nullable field and pagination contracts before consumers use them.
- Add an isolated disposable PostgreSQL test database, fixtures for two owners and nested trees, rollback/failure injection, API harness, fake Clock/Calendar/Mail/Push interfaces, and a CI database service. Expand Vitest patterns and scripts so integration tests actually execute; remove empty-suite allowance once real unit coverage exists.

**Exit:** migrations apply to an empty test database; repeatable test setup cannot target development/production; database constraints reject invalid ownership/state; injected failures roll back; real integration tests run in CI. Updated schema and initial OpenAPI match the services. Public feature routes arrive in later milestones.

### M03 — Build the bilingual responsive shell

Completed on 18 November 2026. See [M03 evidence](implementation-evidence.md) for the tested preview and remaining acceptance work.

- Turn the working copy deck into runtime VI/EN catalogs with key/placeholder checks and localized date/time formatting. Support pre-login language choice, correct document language, and authenticated preference persistence when M04 is available.
- Implement W-01/W-02 navigation, desktop task/detail layout, mobile navigation/full-screen editor primitives, accessible forms/dialogs, notifications/toasts, and focus restoration.
- Establish shared loading, empty, validation, retry, conflict/reload, stale-session, and unsaved-change patterns. Wire real feature data as each route is delivered; do not present unfinished routes as functioning features.

**Exit:** the shell works at 360px, tablet, and desktop in both languages, with keyboard navigation, readable long content, labeled controls, modal focus behavior, and no horizontal overflow. Runtime catalog tests pass. This is partial AT-16/17 evidence, not completion of those stories.

### M04 — Deliver secure accounts and sessions

Completed on 18 November 2026. Registration and sessions passed the M04 checks. Full onboarding acceptance includes the email and recovery work in M05. [M04 evidence](implementation-evidence.md#m04--secure-accounts-and-sessions)

- Implement registration/login/logout, CSRF bootstrap, protected `/app` routes and APIs, `/me`, and safe login return paths. Registration returns generic 202 for new/existing addresses, creates no automatic session, and creates one Inbox/default preferences atomically for a new user.
- Use benchmarked Argon2id, hashed opaque session tokens, rotation/revocation, production cookie attributes, exact-origin/CSRF controls, shared PostgreSQL throttling, expiry, bounded requests, and secret-free logs.
- Complete W-07 account screens in VI/EN. Persist locale, display name, and validated IANA timezone; defer timezone replanning effects to M07 and automation integration.
- Establish negative authorization tests for each endpoint now, then expand the matrix as resources are added. Account-access email enqueueing is completed by M05; registration is not fully accepted before then.

**Exit:** unauthenticated requests expose no data; login/logout/idle and absolute expiry behave correctly; duplicate registration races create one account/Inbox; invalid origin/CSRF and enumeration probes fail safely. AT-01 and relevant AT-02/16/17 assertions pass for delivered routes.

### M05 — Finish onboarding, account mail, and password recovery

- Implement generic registration/account-access and reset-request confirmations, expiring one-use reset tokens, password replacement plus session revocation in one transaction, and used/expired-link screens.
- Add encrypted, expiring email outbox payloads and a small independently runnable dispatcher with controlled retries and a local capture adapter. It must work without a selected paid provider; integrate its lifecycle into M11 later.
- Render account/reset mail in VI/EN, use an allowlisted application origin, avoid token disclosure in URLs/logs/referrers, and purge sensitive payloads on success/expiry. Queue insertion must be durable before returning the generic accepted response.
- Prepare a provider adapter contract and configuration requirements. Real provider/credential verification is completed at M17; local captured mail is not claimed as external delivery.

**Exit:** a user can register, log in, request a reset, consume the captured link once, and log in with the new password. Two concurrent consumers yield one success; old sessions and expired/used tokens fail. AT-02 is covered, and mail retry/failure states are truthful.

### M06 — Deliver Inbox, personal lists, and basic task CRUD

Completed on 19 November 2026. AT-03 and the core list lifecycle assertions passed. Recurrence and notification cancellation follow in M11–M15. [M06 evidence](implementation-evidence.md#m06--inbox-personal-lists-and-basic-task-crud)

- Implement owned list create/rename/delete and protected Inbox. Add title-only task creation, details/edit/delete, description, priority, status, list selection, and server-resolved medium/todo/Inbox defaults.
- Enforce trimmed 1–200-character titles, bounded descriptions, strict writable fields, and version conflicts. Retain form edits on error and prevent repeated pending submissions.
- Implement W-03/W-05 list/task interactions, destructive counts including descendants, fresh confirmation after changed versions/counts, and navigation to Inbox only after committed list deletion.
- Build transactional cascade deletion through current tables and a shared cancellation boundary; extend it for series/jobs/notifications in later milestones. Do not mark full AT-07 or AT-15 complete before automation exists.

**Exit:** owner-isolated CRUD works through browser/API; dated Inbox membership is supported when M07 adds deadlines; direct database/runtime deletion of Inbox fails; rollback preserves list content. AT-03 and core AT-07 assertions pass with VI/EN and mobile coverage.

### M07 — Prove calendar semantics and deliver deadlines/timezones

Completed on 20 November 2026. The automated deadline assertions for AT-04 and UAT-04/24 passed. [M07 evidence](implementation-evidence.md#m07--deadlines-and-timezones)

- Implement an injected calendar adapter using supported calendar tooling. Prove D-05's first-valid instant for DST gaps and earlier instant for overlaps before using it in stored deadlines or jobs.
- Support no deadline, date-only, and date+time; reject time without date. Store input wall time, recorded zone/instant for timed tasks, and immutable scheduled boundaries separately for future occurrences.
- Make standalone date-only deadlines follow the current profile zone; keep existing timed instants/zones and series calendars unchanged on profile-zone edits. Recompute affected date-only boundaries and provide a transactional revision/replanning hook for jobs.
- Deliver date/time validation, overdue display, visible timezone settings/impact copy, and time/date clearing behavior. Reminder selection and live cancellation are completed in M14.

**Exit:** fixed-clock tests pass for Asia/Ho_Chi_Minh midnight and New York/Berlin gap/overlap fixtures, including New York 2027-03-14 02:30 → 03:00. No server-local arithmetic controls business dates. AT-04 deadline assertions and UAT-04/24 pass; reminder-related portions remain pending M14.

### M08 — Deliver subtask integrity and atomic lifecycle changes

- Implement nested subtask creation/edit/delete and same-owner/list constraints. Reject self-parenting, cycles, cross-owner references, and nested recurrence.
- Complete a parent and all unfinished descendants in one transaction with a consistent timestamp; child completion leaves ancestors unchanged; reopen clears only the selected task. Integrate cancellation hooks for all affected descendants.
- Move a parent and its descendants atomically, maintaining composite constraints and list counts/versions. Verify concurrent hierarchy mutations follow the shared owner-lock protocol.
- Deliver W-03 hierarchy controls and paginated large-tree loading without unbounded responses.

**Exit:** AT-05/06 core behavior and UAT-07/08 pass; injected failure leaves no partial state; concurrent cycle insertion and subtree moves cannot break integrity. Later M14/15 verify the associated reminder/digest effects before those assertions are considered complete.

### M09 — Deliver planning and discovery views

- Implement Inbox, owned lists, Today, Upcoming, and Completed using shared queries. Today contains unfinished tasks due on the current user-local date; Upcoming contains unfinished tasks after today; dated tasks remain in Inbox. Undated tasks do not appear in Today/Upcoming.
- Add title/description search, combined status/priority/list/date filters, due/priority/created sorting, deterministic null/tie handling, and signed filter-bound cursors. Default limit 50, maximum 100; invalid/mismatched cursors fail validation.
- Deliver W-01/W-02 filter states, explicit Load more, no-results/retry behavior, complete/reopen refresh, and safe task deep links. Confirm behavior when a task is deleted or a session expires.

**Exit:** AT-08/09 and UAT-21 pass across local-midnight boundaries, mixed lists, two owners, null deadlines, and static multi-page fixtures. Search payloads remain data. Both locales retain filters after retry and work on mobile. Cursor traversal is documented without promising snapshot isolation under edits.

### M10 — Finish the dashboard and personal settings

Completed on 22 November 2026. AT-10 passed for owner-scoped counts, matching filters, deadline boundaries, and updates after mutations. Browser tests verified profile and language persistence across reload and login. [M10 evidence](implementation-evidence.md#m10--dashboard-and-personal-settings)

- Implement US-10/P1 active/completed/overdue counts using the same filter/timezone definitions as task views; include zero-data and error states.
- Finish profile/language settings and refresh counts/navigation after edits, completion, and deletion. Reserve notification controls for functional M14/M15 behavior.
- Review the complete account → capture → organize → plan journey as the first broad working-product checkpoint. Capture defects against their owning milestones.

**Exit:** AT-10 passes; counts never include another owner and agree with corresponding filtered task results. Profile/language changes persist across reload/login. Increment A/B features are reviewable, while automation and final acceptance remain pending.

### M11 — Prove durable worker, cancellation, and external delivery protocols

Completed on 22 November 2026. Competing-worker, deletion, lease recovery, and forced-crash tests passed. M11 added a durable handoff guard to protect deletion when the pinned database session is lost. [M11 evidence](implementation-evidence.md#m11--durable-worker-and-cancellation)

- Add automation storage: recurrence templates/series/slot ledger, revisioned reminders/jobs, per-device delivery states, encrypted subscriptions, in-app notifications, constraints/indexes, and migration tests. Extend list/task cascade deletion through the full graph.
- Build an independent supervised Node worker with durable PostgreSQL claiming, lease tokens, expiry recovery, bounded work, retries/backoff, graceful shutdown, heartbeat, and injected adapters. Integrate the account-mail dispatcher without making it depend on browser requests.
- Run the mandatory engineering spike: two workers, owner/list/series/task/job lock order, deletion-first and generator-first interleavings, claimed-job cancellation, stale revisions, lease expiry, and crashes before/after commit/provider acceptance.
- Prove final eligibility checks and the owner-lock dispatch protocol with bounded provider calls outside SQL transactions. Test pinned-connection loss, uncertain unlock, and unknown delivery outcomes. Use barriers rather than timing sleeps. If the design fails, revise the engineering protocol and repeat the evidence before accepting automation.
- Persist logical idempotency independently of retries; track accepted deliveries per device, suppress stale/historical attempts, and expose unknown outcomes honestly. Queue payloads cannot recreate deleted domain records.

**Exit:** deterministic integration tests and fake-adapter call counts prove no data resurrection and no new provider handoff after deletion commits under the tested protocol. Already accepted push delivery is explicitly non-recallable; external exactly-once delivery is not claimed. The spike report, schema, worker commands, and operational assumptions are recorded. Repeat these tests against real domain flows in M12–M16.

### M12 — Deliver weekly recurrence and occurrence lifecycle

- Implement weekly series creation plus first occurrence atomically; interval 1/2/3, nonempty ISO weekdays, Monday-week anchor, matching start date, series timezone, and preview from the same calendar engine.
- Generate subsequent instances only after the preceding original scheduled boundary, independently of completion or per-instance deadline edits. Clone template subtasks with fresh IDs; instances have independent state.
- Preserve unique `(series_id, effective_local_date)` slot reservations even after occurrence deletion. Catch up every eligible missed slot in batches of at most 100 per series/transaction, immediately requeue the remainder, and retain at most the next unexpired occurrence after catch-up.
- Separate Edit occurrence/Edit series and Delete occurrence/Delete series. Series template/rule edits affect ungenerated slots, advance revisions when appropriate, and never reuse reserved dates. Preserve past occurrences on series deletion and remove those whose original scheduled boundary is still future; list deletion removes all history.
- Finalize the supported series PATCH fields in OpenAPI before exposing controls. Any frequency/timezone/start-date replacement flow needs an explicit engineering design preserving the accepted slot/history rules; do not silently reinterpret existing instances or invent a new product default.

**Exit:** AT-13, weekly AT-15, and UAT-12/13/14/19/26 pass: all interval fixtures, more than 100 missed slots, two generators, deleted occurrences, edits/revisions, and all deletion orderings. No early future generation or replay of historical reminders occurs. W-04 preview agrees with generated dates.

### M13 — Deliver monthly recurrence and missing-day policy

- Implement monthly sets 1–31, matching effective start dates, skip-month/use-last-day policies, and deduplication after actual-date normalization.
- Implement the required W-04 policy dialog whenever selected days include 29/30/31. Save requires explicit confirmation; cancel retains the unsaved editor; changed days require reconfirmation when applicable. Direct API writes enforce the required policy too.
- Reuse weekly generation, ledger, revision, template, deletion, and catch-up services; verify both calendar variants rather than adding a separate weaker worker path.

**Exit:** AT-14 and UAT-15/16/17/18/19 pass for every month, leap/non-leap February, and 29/30/31 collisions. February 2027 last-day yields one February 28 occurrence. Preview, stored policy, and engine output agree. Repeated generation/series edits cannot recreate reserved dates.

### M14 — Deliver deadline reminders and browser push

- Add unique multi-select offsets 0/15/30/60/120/1440 minutes, default none, only for dated+timed tasks. Schedule eligible fire times; skip already-past offsets; preserve at-due behavior and suppress stale retries after the due instant.
- Integrate schedule revisions and cancellation on due edits, time/date clearing, completion, subtree changes, occurrence/series/list deletion, and relevant profile settings. Cover claimed jobs as well as pending jobs.
- Implement opt-in push subscriptions, encrypted storage, endpoint/redirect validation against SSRF, key rotation support, revocation, per-device acceptance, localized minimal payloads, and an authenticated deep-link flow via a service worker.
- Request browser permission only after the explicit user action. Show distinct denied/unsupported/unsubscribed/temporary-error states. Provide local fake transport for deterministic tests; record real supported-browser/provider verification at M17.

**Exit:** AT-12 and the remaining reminder portions of AT-04/05/06 pass, including UAT-05/06/11/25. Three selected 30/60/120-minute offsets create three eligible jobs; stale revisions never hand off. Mixed multi-device success, permanent refusal, transient failure, unknown acceptance, completion/deletion races, and closed-tab operation have recorded evidence.

### M15 — Deliver Daily Summary and in-app fallback

Completed on 23 November 2026. [M15 evidence](implementation-evidence.md#m15--daily-summary-and-in-app-notifications)

- Implement enabled-by-default in-app Daily Summary at 06:00 local, configurable time/on-off, and optional browser push independent of in-app enablement/availability.
- Build Today and tomorrow-through-Sunday groups without overlap. Exclude completed tasks; sort priority descending, due time ascending/null last, created time, then ID. Preview five per group with totals and View all.
- Keep one logical digest identity per owner/local date across time, timezone, and locale edits. Assemble from current task state at dispatch; create the in-app summary once and track each subscription separately. Replan pending timing transactionally.
- Deliver W-06 notification settings/summary, owned paginated notifications/read state, deleted-target handling, and localization. List deletion must redact/delete related stored notification content.
- Recover current-day late summaries only while that local day is current. Never replay historical digests or old deadline pushes after downtime.

**Exit:** AT-11 and UAT-09/10/11 pass at default/edited times, Sundays, local-midnight/DST boundaries, denied push, two-worker retries, and downtime. Summary content uses current data and has correct totals; completion/deletion never leaks stale owned content. All story acceptance assertions now have implementation candidates for M16 verification.

### M16 — Verify the complete MVP candidate

Completed on 23 November 2026. The owner deferred native Safari support and its manual VoiceOver checks to a future milestone. [M16 verification record](m16-release-verification.md)

- Run the full AT-01–AT-17 matrix, all 26 UAT-equivalent automated scenarios, and ownership-negative tests for every ID route, including notification/subscription/series/subtask endpoints. Populate actual suite paths only after implementation and execution.
- Repeat recurrence/reminder/digest/list deletion races against the complete services, including crash/restart, expired claims, reset consumption, changed versions, queue recovery, and ambiguous provider outcomes.
- Review authentication, CSRF, injection/XSS, request limits, secrets/log redaction, cookie attributes, push SSRF, runtime database permissions, and user-data caching across two sessions/users.
- Verify every screen/state/mail/push/error in VI/EN. Run actual create/edit/complete/delete/settings/recurrence flows at 360px, tablet, desktop, keyboard-only, and the documented browser matrix. Inspect screenreader output, focus, contrast, and 44px touch controls; target WCAG 2.2 AA for core flows.
- Select and document representative fixture sizes, concurrency, environment, and measurement method. Measure the proposed p95 CRUD API target below 500ms, query plans/indexes, tree operations, catch-up lock duration, and worker lag; report observed results rather than treating the proposed target as an existing guarantee.
- Resolve all critical/high defects, reconcile OpenAPI/schema/operator docs with implementation, and assemble a release-candidate evidence index.

**Exit:** the P0 assertions in scope and planned P1 dashboard assertions pass, with suite links and revision-specific evidence. Baseline UAT flows are ready for owner execution within the verified browser scope. Record language, accessibility, and performance findings, and track the deferred native checks in the M16 report. Resolve any known critical or high defects, cross-user leakage, or data loss.

### M17 — Prepare a deployable, recoverable release candidate

- Prepare concrete hosting/service configuration for the two Node processes, PostgreSQL, HTTPS/origin, transactional email, Web Push/VAPID, encrypted payload/subscription/session secrets, monitoring, backups, and retention. Present cost/account choices to the owner when they are needed.
- After the necessary service access and explicit deployment authorization exist, provision a staging candidate, configure real mail/push adapters, and exercise registration/reset and supported-device push. No purchase or deployment is assumed by this plan.
- Create a release workflow: tests/build, migrate once, compatible web/worker rollout, readiness/health checks, and post-deploy smoke tests. Define rollback or roll-forward for each schema change; do not assume a destructive migration can safely be reversed.
- Perform a fresh-database migration and restore drill, including restoring data into an isolated environment, worker restart/lease recovery, pending jobs, and verification that deleted data does not reappear.
- Document operator commands, backup/restore ownership and agreed retention, secret rotation, queue retry/unknown-outcome handling, alerts for worker heartbeat/queue age/errors, and the incident/recovery procedure. Validate agreed recovery expectations with measured drill results.

**Exit:** a revisioned candidate runs in the agreed release environment; real provider results, HTTPS/cookie checks, monitoring/alerts, backup restore evidence, deployment/recovery runbooks, and known browser notification limitations are available. Missing service access or deployment permission leaves this milestone pending while local preparation can finish.

### M18 — Complete owner UAT and release MVP v1

- Give the owner a concrete candidate, test accounts/fixtures without exposed secrets, steps/expected results for UAT-01–26, and extra AT-02/05/08/10 cases not fully represented by numbered baseline UAT.
- Record pass/fail and defects, repair failures, and rerun affected automated/manual checks against the same candidate revision. Rebuild/redeploy a new candidate if implementation changes.
- Present the final evidence index, known limitations, operational readiness, and release notes for owner acceptance. The release decision concerns the working candidate, not renewed approval of existing defaults.
- After explicit release/deployment authorization, complete the production rollout, post-release core-flow and worker checks, version/tag/release record, and handover. If staging is already the intended release environment, document the agreed promotion process instead of assuming a second environment is required.

**Exit:** owner accepts UAT and release; all 16 P0 stories plus the planned P1 dashboard are delivered; no critical/high defect remains; production and worker checks pass; runbooks/evidence identify the released revision. Only then mark MVP v1 complete.

## Acceptance ownership map

AT IDs retain their existing meanings in the [QA plan](pre-development/test-plan.md). A later milestone in a row closes cross-feature effects; earlier partial delivery does not prematurely close the story.

| Story / check                              | Delivery milestones               | Baseline UAT        |
| ------------------------------------------ | --------------------------------- | ------------------- |
| US-01 / AT-01 authentication and ownership | M04, every new route, M16         | 01, 02              |
| US-02 / AT-02 onboarding and recovery      | M04, M05, real-provider check M17 | Additional AT cases |
| US-03 / AT-03 task creation                | M06                               | 03                  |
| US-04 / AT-04 task/deadline editing        | M06, M07, M14                     | 04, 06, 24, 25      |
| US-05 / AT-05 complete/reopen              | M08, M14, M15                     | Additional AT cases |
| US-06 / AT-06 hierarchy                    | M08, M12, M14                     | 07, 08              |
| US-07 / AT-07 lists and protected Inbox    | M06, M11–M15                      | 20                  |
| US-08 / AT-08 planning views               | M09                               | Additional AT cases |
| US-09 / AT-09 discovery                    | M09                               | 21                  |
| US-10 / AT-10 dashboard (P1, included)     | M10                               | Additional AT cases |
| US-11 / AT-11 summary                      | M15                               | 09, 10, 11          |
| US-12 / AT-12 reminders                    | M14                               | 05, 06, 25          |
| US-13 / AT-13 weekly recurrence            | M12                               | 12, 13, 14, 19, 26  |
| US-14 / AT-14 monthly recurrence           | M13                               | 15, 16, 17, 18, 19  |
| US-15 / AT-15 deletion versus workers      | M11–M16                           | 20                  |
| US-16 / AT-16 VI/EN                        | M03 onward; complete review M16   | 22                  |
| US-17 / AT-17 responsive/accessibility     | M03 onward; scoped review M16     | 23                  |

M16 consolidates execution evidence; M18 records owner UAT for **every UAT-01–26** and the additional AT cases. D-01 maps to M04/05; D-02 to M06/09; D-03 to M06/11/12; D-04 to M07/09/10; D-05 to M07/12/14/15; D-06–D-09 to M11–M15; D-10 to M06/08; D-11 to M14/15. W-01/02 map to M03/09/10, W-03 to M06–M08/14, W-04 to M12/13, W-05 to M06/12, W-06 to M07/10/14/15, and W-07 to M04/05.

## Evidence, risks, and owner inputs

Record each completed milestone in the [implementation evidence index](implementation-evidence.md), created with M01. Each entry contains status/date, code commit, commands/results/environment, linked test files and AT/UAT assertions, review/demo steps, defects/limitations, and follow-up dependencies. Keep manual review and fake-provider results distinct from real browser/provider verification. `check:handoff` remains an integrity check; it cannot certify product acceptance.

| Risk or input                                       | Resolution point                                                             | Required evidence / action                                                                    |
| --------------------------------------------------- | ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Turbopack production build failure                  | M01 resolved with supported Webpack build                                    | Reproduction and passing host production smoke suite recorded in implementation evidence      |
| Cross-user access or hierarchy inconsistency        | M02/M04 onward; full M16 sweep                                               | DB constraints, every-ID denial matrix, rollback and concurrent-mutation tests                |
| DST and calendar drift                              | M07 before automation                                                        | Fixed-clock gap/overlap/midnight and interval fixtures                                        |
| Delete/generate/send races                          | M11 before automation acceptance; M12–M16 regression                         | Barrier-based two-worker/crash evidence and fake-adapter call counts                          |
| Push blocked, revoked, or ambiguous                 | M14/M15/M17                                                                  | Permission-aware UX, in-app fallback, per-device outcomes, real-device limitations            |
| Unbounded downtime recovery or write contention     | M11/M12/M16                                                                  | Bounded 100-slot batches, complete recovered history, measured lock/queue behavior            |
| Production hosting/mail/domain/push access and cost | Prepare requirements M05/M11/M14; owner choice/access before M17 integration | Concrete configuration/options and costs; explicit authorization for paid services/deployment |
| Operator, retention, backup, and alert destination  | Prepare M16; settle and verify M17                                           | Named operational owner, actual restore result, agreed retention/recovery expectations        |
| Optional target release date                        | Owner can supply at any time                                                 | Replan after measured milestone throughput; no date invented here                             |
| Final product acceptance                            | M18                                                                          | Owner UAT/release decision against a specific working revision                                |

The next milestone is **M17 — Prepare a deployable, recoverable release candidate**. Branch it from `codex/m16-release-verification`.
