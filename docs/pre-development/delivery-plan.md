# Solo-project milestone plan

Updated on 17 November 2026. **Owner: the user as PO/PM. Engineer: Codex.** Product defaults D-01..D-11 and wireframes W-01..W-07 are approved; see [the approval record](approval-record.md). Track completed, verified milestones rather than inventing a staffed team's sprint capacity or calendar estimates. No target date or paid service is assumed.

The [detailed MVP v1 implementation plan](../mvp-v1-plan.md) expands these increments into M00–M18 with work packages, dependencies, test/UAT mapping, and release gates. M00 is committed as `7b80b2e`; M01 completed on 18 November 2026 with [verification evidence](../implementation-evidence.md). M02–M18 remain pending. Its current verification note supersedes historical setup pass results for planning the next execution step.

| Stage             | Work and reviewable exit                                                                                                                   | Owner / dependency                                                                                 |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| Preparation       | Product defaults/UX approved; source drafts reconciled; local setup verified                                                               | Complete for current product decisions                                                             |
| Increment A       | Migrations, auth/session security, ownership, Inbox/lists, task CRUD, nested completion, VI/EN foundation; AT-01..07 and relevant AT-16/17 | Codex implements/tests; owner reviews working milestone                                            |
| Increment B       | Today/Upcoming/Completed, filters/sort/pagination, dashboard; AT-04/08/09/10 and localized responsive flows                                | Codex; depends on A and shared deadline/calendar adapter                                           |
| Automation spikes | Prove DST resolver, durable worker cancellation/lease/crash behavior, fake mail/push adapter contracts                                     | Codex; required before accepting affected Increment C work, not a new PO gate                      |
| Increment C       | Digest/in-app fallback, due reminders, weekly/monthly recurrence and required policy modal; AT-11..15                                      | Codex; depends on data/time semantics and spike evidence; configure external providers when needed |
| Increment D       | Full concurrency/security/load tests, language/a11y review, migration/backup/deployment runbook, UAT and release review                    | Codex supplies evidence; owner accepts release                                                     |

Reminders, recurrence, and bilingual UI remain v1 scope. Build translations and accessibility into every slice; hardening confirms them across the completed product. Stage names describe dependencies, not separate product releases or promised sprint lengths.

## Remaining owner decisions when relevant

- Review working milestones and resolve any new user-visible tradeoff that changes the accepted rules.
- Choose hosting/domain/email service and approve costs before purchases or deployment. Codex prepares concrete options/configuration first; no paid account is needed for the current documentation or local scaffold.
- Supply an optional target date if one becomes important; otherwise keep delivery milestone-based.
- Perform UAT and approve release when the working product and verification evidence are available.

Engineering schema/API/security choices, tests, and the automation spikes belong to Codex. No external UX/QA/tech-lead staffing or separate team-capacity form is required for this solo-project arrangement. Actual business suites and release evidence remain outstanding; product approval is not a test result.
