# QA handoff and acceptance traceability

Status: **planning complete; product tests not implemented**. The [manifest](test-traceability.json) maps all 16 P0 stories and the P1 dashboard story to specific assertions, test levels, future file locations, UAT IDs, and accepted decisions. D-01..D-11 and W-01..W-07 were approved by the owner as PO/PM on 17 November 2026; see [the approval record](approval-record.md). `planned_files` do not exist yet and are not links to executable coverage. Only `implemented_files` may count as existing automation.

| Story      | Check | Baseline UAT        | Main verification                                                |
| ---------- | ----- | ------------------- | ---------------------------------------------------------------- |
| US-01      | AT-01 | 01,02               | Authentication, session lifecycle, every-ID ownership denial     |
| US-02      | AT-02 | Additional coverage | Registration/reset, token consumption and enumeration resistance |
| US-03      | AT-03 | 03                  | Minimal create, defaults, input validation                       |
| US-04      | AT-04 | 04,06,24,25         | Due states, timezone boundary, edits and stale jobs              |
| US-05      | AT-05 | Additional coverage | Complete/reopen timestamp and digest/reminder effects            |
| US-06      | AT-06 | 07,08               | Recursive atomic completion and hierarchy integrity              |
| US-07      | AT-07 | 20                  | List lifecycle, protected Inbox, confirmation and cascade        |
| US-08      | AT-08 | Additional coverage | Inbox/Today/Upcoming/Completed semantics and states              |
| US-09      | AT-09 | 21                  | Combined search/filter/sort and deterministic pagination         |
| US-10 (P1) | AT-10 | Additional coverage | Scoped dashboard counts                                          |
| US-11      | AT-11 | 09,10,11            | Digest timing/grouping/dedup/fallback                            |
| US-12      | AT-12 | 05,06,25            | Timed reminders and cancellation/rescheduling                    |
| US-13      | AT-13 | 12,13,14,19,26      | Weekly interval, due-triggered generation and recovery           |
| US-14      | AT-14 | 15,16,17,18,19      | Monthly policy, leap dates, mapping collisions                   |
| US-15      | AT-15 | 20                  | Forced deletion/generation/dispatch interleavings                |
| US-16      | AT-16 | 22                  | Runtime localization completeness and persistence                |
| US-17      | AT-17 | 23                  | Actual responsive product flows and accessibility                |

All 26 baseline UAT scenarios are represented. The baseline lacks dedicated numbered UAT for parts of US-02/05/08/10, so explicit AT assertions fill those planning gaps without inventing a passed UAT result. Onboarding is accepted under D-01 and remains P0. Codex implements the mapped tests alongside the corresponding features.

## Test harness to add alongside implementation

- Pure calendar/validation tests: Vitest with injected clock/calendar, timezone/locale arguments, and fixed fixtures. Current UTC test environment is a default, not the user's timezone.
- PostgreSQL integration tests: disposable test database separate from development, production migrations applied from scratch, two owners, multiple lists, nested subtasks, and two worker connections. CI must add the database service and an integration test command/include pattern when this harness exists; current Vitest matches only source/unit tests.
- API tests: real HTTP handlers and database with session cookies/CSRF tokens, bounded request bodies, fake mail/push adapters, and the complete every-ID negative matrix.
- E2E: real app and backend with deterministic fixtures; desktop Chromium plus 360px mobile first, then confirm target browser matrix during UX/platform review. Mock permission states and push transport rather than relying on an OS notification appearing.
- Manual review: Vietnamese/English wording, keyboard/screenreader use, actual browser/OS push limitations, contrast, and UX approval. Do not report these as automated results.

Never add skipped or todo business tests solely to make this checklist look complete. Introduce assertions against real feature behavior, then populate implemented_files with the actual files. Preserve planned status until code exists and reviewed assertions run. A file existing alone is not evidence that a test passed.

## Fixed fixtures and expected results

| Fixture                                     | Expected under proposed decisions                                                                                 |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Asia/Ho_Chi_Minh date-only 2026-11-17       | Still active at 2026-11-17T16:59:59Z; overdue at 2026-11-17T17:00:00Z                                             |
| New York 2027-03-14 02:30 gap               | D-05 first-valid policy resolves to 03:00 local, 07:00Z; separate test rejects accidental use of compatible=03:30 |
| New York 2027-11-07 01:30 overlap           | Earlier occurrence, 05:30Z                                                                                        |
| Berlin 2027-03-28 02:30 gap                 | First valid 03:00 local, 01:00Z                                                                                   |
| Berlin 2027-10-31 02:30 overlap             | Earlier occurrence, 00:30Z                                                                                        |
| Weekly start Monday 2026-11-16, Mon/Wed/Fri | Interval 1: Nov 16/18/20/23; interval 2: Nov 16/18/20/30; interval 3: Nov 16/18/20 then Dec 7                     |
| Monthly day 31, April 2027                  | Skip: no April slot; last-day: Apr 30                                                                             |
| Monthly 29/30/31, February 2027             | Skip: no slot; last-day: one Feb 28 slot                                                                          |
| Monthly 29/30/31, February 2028             | Skip: Feb 29 only; last-day: one Feb 29 slot                                                                      |
| Sunday daily digest                         | Today has Sunday tasks; This week has no later-day tasks                                                          |
| Worker offline for >100 eligible slots      | Multiple bounded batches eventually recover all eligible dates, exactly one slot reservation per actual date      |

Verify fixtures against the implemented calendar adapter and timezone database. A proposal change updates these expectations before implementation; never change the implementation silently to match an unapproved assumption.

## Concurrency evidence required

Use barriers/latches around read/lock/commit/send boundaries instead of timing sleeps. Demonstrate generator-first and delete-first schedules, two generators, completion against reminder dispatch, revision change against a claimed job, deleted occurrence against catch-up, and two concurrent reset token consumers. Inject failures before commit, after commit, before provider acceptance, and after acceptance but before recording. Assert both database state and fake adapter call counts, including unknown delivery outcomes. Restart workers with expired leases and verify no data resurrection.

## CI and completion rules

`npm run check:handoff` verifies the authored mapping and copy deck. M03 adds [production shell smoke tests](../../tests/e2e/setup.spec.ts) and [preview interaction tests](../../tests/e2e/shell.spec.ts) at desktop, tablet, and mobile widths. Those checks provide partial AT-16/17 evidence. UAT-23 requires real product flows.

M04 adds [account integration](../../tests/integration/auth.test.ts) and [browser account flows](../../tests/e2e/accounts.spec.ts) for partial AT-01/02/16/17. Both suites use disposable PostgreSQL databases. Full onboarding and per-resource authorization coverage arrive over later milestones.

For each implemented slice: acceptance assertions run, negative ownership tests pass, the manifest gains real file references, and CI captures results for the current revision. Release still requires all P0 UAT, reviewed concurrency results, completed bilingual/accessibility checks, zero critical/high defects, and stakeholder release acceptance. PM capacity is not a substitute for those gates.
