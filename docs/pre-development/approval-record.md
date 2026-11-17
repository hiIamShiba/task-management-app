# Product approval record

Date: **17 November 2026** (Asia/Saigon). Approver: **project owner (the user), acting as PO/PM**. Engineer: **Codex**, responsible for architecture, implementation, security, and automated verification.

The PO/PM approved the recommended product defaults and wireframes in this chat: “Ok, approve the recommend defaults and wireframes.” This accepts the eight product groups summarized for review and their D-01..D-11 recommendations in the decision register, plus the W-01..W-07 navigation and interaction direction. DEC-01..10 remain unchanged.

| Approved area               | Decision references | Result                                                                                                                                    |
| --------------------------- | ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Accounts                    | D-01                | Email/password, self-registration/reset, no mandatory email verification initially                                                        |
| Inbox and views             | D-02/D-04           | Inbox membership includes dated tasks; Today/Upcoming show the agreed unfinished date ranges                                              |
| Deletion                    | D-03                | Permanent list cascade; occurrence deletion preserves series; series deletion keeps past and removes not-yet-due occurrences              |
| Task defaults and hierarchy | D-08/D-10           | Medium/todo defaults, 200-character trimmed title, same-list subtasks, recursive completion and selected-task-only reopening              |
| Timezones                   | D-05                | Current user zone for standalone date-only deadlines; recorded zones for timed deadlines/series; first-valid gap/earlier overlap handling |
| Recurrence                  | D-06/D-07/D-08      | ISO Monday week anchor, matching initial date, actual-date monthly deduplication, independent cloned subtasks, edits to ungenerated slots |
| Recovery                    | D-09                | Recover missed recurring slots in bounded batches; no historical reminder/digest replay                                                   |
| Notifications               | D-11                | Multi-offset reminders default none; in-app summary default on; separate push consent; disjoint week grouping and five-item previews      |
| UX direction                | W-01..W-07          | Desktop/mobile views, editor, recurrence/policy modal, deletion confirmation, settings/summary, and auth flows                            |

The bilingual copy deck is the working content baseline for those approved flows. Wording and detailed visual styling can be refined during implementation, as stated in the approval request; final language/accessibility review occurs on working screens.

## Engineering disposition

Codex adopts the existing Next.js/TypeScript/Tailwind/PostgreSQL foundation and the technical design as the implementation direction. Schema, API, session security, worker protocols, and test tooling are engineering responsibilities. The owner is not being asked to sign technical internals or arrange an external tech-lead review.

The worker/calendar concurrency spikes and actual business suites remain engineering work. Their results are required before the corresponding automation slice is accepted; no spike, test execution, or full-system technical sign-off is claimed by this approval record. Foundation implementation can be planned against the approved product and UX inputs.

D-12's runtime architecture is an engineering choice. Paid hosting, mail provider, domain, credentials, budget, and production retention choices are deferred until integration/deployment needs them. This approval authorizes no purchases or deployment.

## Delivery and remaining owner involvement

The project has one PO/PM (the user) and Codex as engineer. Track delivery by completed, verified milestones; no staffed sprint estimate or calendar release commitment is assumed. A target date is optional unless the owner supplies one.

No further product approval is needed for the current defaults/flows. Later owner actions are review of working milestones, UAT/release acceptance, and external service/budget decisions when relevant. Engineering validation and implementation remain outstanding; this turn records approval and reconciles documentation without starting feature code.
