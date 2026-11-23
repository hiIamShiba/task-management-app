# M16 release verification

Verification began on 23 November 2026 in Asia/Saigon on `codex/m16-release-verification`, based on M15 commit `77daa88`. The [acceptance traceability manifest](pre-development/test-traceability.json) maps AT-01–17 to the executable suites. The numbered scenarios here describe engineering verification. Owner acceptance remains in M18.

| Verification                                  | Result                                                                                                                       |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `npm run check`                               | Passed lint, typechecking, handoff validation, OpenAPI consistency, and formatting.                                          |
| `npm run test:unit`                           | 40 passed.                                                                                                                   |
| `npm run test:integration`                    | 110 passed across 12 suites on disposable PostgreSQL 18 databases.                                                           |
| Production build and five Playwright projects | 171 passed across Chromium, Firefox, and Windows WebKit. Two closed-tab push variants were skipped outside desktop Chromium. |

M16 closed on 23 November 2026 after the owner deferred native Safari support and manual VoiceOver verification. The Playwright results cover Chromium, Firefox, and Windows WebKit. Locate the verified code with `git log -1 --format=%H --grep="^test: verify M16 release candidate locally$"`.

## Security and worker results

- The public ID matrix compares missing and foreign resources in two authenticated accounts. It covers list, task, subtask creation, recurrence series, notification, and push subscription routes. It checks anonymous denial, identical foreign and missing responses, and account-bound notification cursors. [Ownership suite](../tests/integration/resource-ownership.test.ts)
- Account tests exercise origin and CSRF enforcement, token revocation, idle and absolute expiry, reset races, rate limits, HTTPS cookie attributes, and safe returns. Request-body limits, signed cursors, redacted errors, and database role separation have independent tests. React renders user titles as text, and search parameters use bound SQL values. [Account security](../tests/integration/auth.test.ts), [reset flow](../tests/integration/account-onboarding.test.ts), [HTTP contracts](../tests/unit/api-foundations.test.ts), [database roles](../tests/integration/foundations.test.ts), [browser task flow](../tests/e2e/task-lists.spec.ts)
- Web Push accepts supported HTTPS endpoints, rejects private addresses at connection time, and uses an HTTPS client that does not follow redirects. Provider outcomes and transport logs exclude decrypted device credentials. The local worker uses fake push and captured mail for test verification. [Transport checks](../tests/unit/push.test.ts), [worker guide](../workers/README.md)
- The combined list-deletion test begins a Daily Summary handoff, waits for deletion to contend for the owner lock, and then completes the first handoff. Deletion invalidates already claimed reminder and recurrence jobs. The second summary push has current counts and the stored summary drops all references to the deleted list. Other tests cover expired leases, crash/restart, stale revisions, and ambiguous outcomes. [Combined race](../tests/integration/digest-jobs.test.ts), [recurrence](../tests/integration/recurrence-generation.test.ts), [reminder lifecycle](../tests/integration/reminder-jobs.test.ts), [worker recovery](../tests/integration/durable-worker.test.ts)

## UAT-equivalent engineering checks

| Scenarios    | Executable coverage                                                                                                                                                                                                                                           |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 01–03        | [Accounts](../tests/e2e/accounts.spec.ts), [route ownership](../tests/integration/resource-ownership.test.ts), [Inbox and list flows](../tests/e2e/task-lists.spec.ts)                                                                                        |
| 04–06, 24–25 | [Deadline and timezone calendar](../tests/unit/calendar.test.ts), [deadline editing and reminder races](../tests/integration/reminder-jobs.test.ts), [browser reminders](../tests/e2e/reminders.spec.ts)                                                      |
| 07–08        | [Task hierarchy](../tests/integration/task-hierarchy.test.ts), [browser subtasks](../tests/e2e/subtasks.spec.ts)                                                                                                                                              |
| 09–11        | [Summary calendar](../tests/unit/digest-calendar.test.ts), [summary scheduling and pushes](../tests/integration/digest-jobs.test.ts), [notification center](../tests/e2e/notifications.spec.ts)                                                               |
| 12–19, 26    | [Weekly calendar](../tests/unit/weekly-recurrence.test.ts), [monthly calendar](../tests/unit/monthly-recurrence.test.ts), [generation and catch-up](../tests/integration/recurrence-generation.test.ts), [recurrence editor](../tests/e2e/recurrence.spec.ts) |
| 20           | [List deletion](../tests/integration/task-lists.test.ts), [worker interleavings](../tests/integration/durable-worker.test.ts), [combined race](../tests/integration/digest-jobs.test.ts)                                                                      |
| 21           | [Planning API](../tests/integration/task-planning.test.ts), [planning UI](../tests/e2e/planning.spec.ts)                                                                                                                                                      |
| 22–23        | [Catalog parity](../src/messages/coverage.test.ts), [language persistence](../tests/e2e/accounts.spec.ts), [keyboard operations and contrast](../tests/e2e/responsive-accessibility.spec.ts), [summary settings](../tests/e2e/notifications.spec.ts)          |

The [recovery](../tests/e2e/account-recovery.spec.ts), [task completion](../tests/integration/task-hierarchy.test.ts), [planning](../tests/e2e/planning.spec.ts), and [dashboard](../tests/e2e/dashboard.spec.ts) suites cover additional AT-02/05/08/10 cases.

## Browser and accessibility review

The review found that shared field errors needed an alert role and that the light-theme control border had 2.97:1 contrast against the card background. The revised border measures 3.56:1. Profile and filter forms now wait for hydration before accepting edits. Task links, subtask completion, and recurrence policy dialogs focus their initiating controls so focus returns on dismiss. Browser push installs its service worker when the user opts in.

The keyboard suite uses actual account and task flows and inspects the editor's accessible role tree. It checks keyboard traversal, validation text associated with the input, focus return, and a 44px completion control. It checks representative text, control, and focus colors in both themes.

On a minimal test page, Windows WebKit skipped a plain link on Tab and reached the same link with explicit `tabindex="0"`. The app now uses explicit tab stops for skip links and task links. A focused retest passed 20 checks in desktop Chromium and Windows WebKit, including the preview editor and actual keyboard task operations.

### Deferred Safari support

When Safari support is scheduled, check native Safari keyboard navigation and VoiceOver speech in English and Vietnamese. Cover skip links and task links, dialog focus and focus return, field labels and validation announcements, and the notification settings flow. Keep Safari-specific push delivery in the scope of that browser's support verification. [Safari keyboard settings](https://support.apple.com/en-ie/guide/safari/ibrw1075/mac)

To run all available engines locally, install the Chromium, Firefox, and WebKit Playwright binaries, set `PLAYWRIGHT_EXTRA_BROWSERS=1`, and run `npm run test:e2e`. The reminder suite uses Chromium APIs and runs on Chromium only. The synthetic closed-tab push case runs on desktop Chromium.

## Performance method

Windows build 26200, Intel i5-14600KF, Node 24.11.0, and PostgreSQL 18 in Docker. The [HTTP measurement](../tests/e2e/release-performance.spec.ts) uses the production build over loopback with 1,121 tasks across five lists, including a 121-node tree. It warms eight CRUD sequences, then records 80 samples per operation across four concurrent clients for one owner. The timed interval includes the HTTP request, session authorization, database work, and JSON decoding. It records a separate single-sample subtree read and completion, and inspects the inbox index plan with PostgreSQL `EXPLAIN ANALYZE`.

The [recurrence test](../tests/integration/recurrence-generation.test.ts) measures the first recovery batch of a backlog exceeding 100 slots, including owner lock acquisition and commit. It measures local retry lag from making the job eligible to processing it. M17 measures staging behavior with the agreed hosting and monitoring.

| Operation              | Local result |
| ---------------------- | -----------: |
| Create p95             |     40.83 ms |
| Read p95               |     15.80 ms |
| Update p95             |     35.68 ms |
| Delete p95             |     39.91 ms |
| Read 121-node tree     |      6.66 ms |
| Complete 121-node tree |    170.63 ms |

The inbox fixture used `tasks_list_idx` followed by a sort and limit. The preliminary 100-slot recovery took 5.31 seconds including owner lock acquisition and commit, enough to exceed the regular write lock timeout. After adding a 500 ms budget checked between slots, the first batch processed eight slots in 612 ms, with 9 ms of local retry lag. The worker completed the remaining backlog without losing or duplicating an occurrence.

To reproduce the measurements, build the app, set `TASK_APP_PROFILE=1`, then run the browser harness with `tests/e2e/release-performance.spec.ts --project=desktop-chromium --workers=1`. Run the 100-plus-slot PostgreSQL fixture with `npm run test:integration -- tests/integration/recurrence-generation.test.ts --reporter=verbose --silent=false -t "rolls back a failed batch"`.
