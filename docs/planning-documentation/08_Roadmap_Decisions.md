# 08 — Roadmap, Decision Log, Risk Register

## 1. Decision Log — customer approved
| ID | Decision | Status |
|---|---|---|
| DEC-01 | v1 requires login; Guest Mode deferred | CONFIRMED |
| DEC-02 | due date with optional due time | CONFIRMED |
| DEC-03 | daily digest default 06:00 customizable; Today/This Week priority-desc | CONFIRMED |
| DEC-04 | task due reminders only when due time exists; presets including 30m/1h/2h | CONFIRMED |
| DEC-05 | recurring weekly multiple weekdays, every 1/2/3 weeks; monthly multiple days | CONFIRMED |
| DEC-06 | next task generated after previous due even if previous incomplete | CONFIRMED |
| DEC-07 | monthly 29/30/31 prompts user to choose skip-month or last-day | CONFIRMED |
| DEC-08 | complete parent => complete all subtasks | CONFIRMED |
| DEC-09 | delete list and all tasks incl recurring; stop future generation | CONFIRMED |
| DEC-10 | UI Vietnamese + English | CONFIRMED |

## 2. Proposed delivery increments (all within v1)
**Increment A: Foundation** — auth, data isolation, lists/Inbox, CRUD tasks, subtask completion, VI/EN framework.  
**Increment B: Planning** — Today/Upcoming/search/filter/sort/dashboard and due date/time rules.  
**Increment C: Automation** — timezone model, scheduler, daily digest, push subscriptions, due reminders, weekly/monthly recurring, missing-day modal.  
**Increment D: Hardening & Release** — load/concurrency testing, i18n QA, permissions, UAT, operational runbook.

Dependencies: Due semantics + timezone before recurring/notification engine; deletion semantics before async jobs; language keys before push localization.

## 3. Risk register
| Risk | Severity | Mitigation |
|---|---|---|
| Browser push blocked/offline/unsubscribed | High | permission-aware UI, in-app fallback, best-effort delivery |
| Background job retry creates duplicate tasks | High | DB unique key, transactions, worker locks |
| Delete list races scheduler | High | deactivate series within transaction; worker rechecks status |
| DST/month boundary calendar errors | High | timezone library, fixed-clock matrix tests |
| Recurrence multi-day collision (30+31 -> 30) | Medium | proposed dedup, formal PO refinement |
| Unexpected scope growth in MVP | High | baseline control; change requests |
| Bilingual strings incomplete | Medium | keyed locales, translation coverage CI |
| Personal-to-team migration complexity | Medium | service ownership abstraction, additive schema migration plan |

## 4. Accepted refinements and engineering ownership
- [D-01..D-11 product defaults](../pre-development/decision-register.md) and W-01..W-07 UX direction were approved by the owner as PO/PM on 17/11/2026; see [approval evidence](../pre-development/approval-record.md).
- Accepted behavior covers auth onboarding, push/in-app defaults, reminder offsets, deletion, weekly anchor, monthly collisions, catch-up, timezone changes, and DST.
- Codex is the engineer and owns schema/API/security/worker implementation and verification. Foundation stack and runtime direction are selected; no external tech-lead sign-off is required from the owner.
- Hosting/provider/account/budget choices are deferred until integration/deployment. Calendar/worker spikes and actual automated tests remain engineering work, not additional product approvals.

## 5. Change control
Once baseline accepted, changing confirmed rules creates CR with: reason, affected FR/US/UAT, UI/API/data migration impact, release priority, owner, sign-off. Proposed implementation defaults may be refined without changing confirmed product scope.

## 6. Pre-development handoff checklist

- [x] Customer decisions DEC-01..10 captured.
- [x] PRD/SRS/User Stories/UX/Data/API/UAT draft aligned to accepted refinements.
  - [x] Cross-document review completed; reconciliation items and proposed defaults recorded in [the decision register](../pre-development/decision-register.md).
  - [x] PO/PM approved D-01..D-11; Inbox/DST/auth/edge-case wording and affected source drafts reconciled with the approval record.
- [ ] Engineer verifies schema/API/worker architecture through implementation evidence.
  - [x] [Schema, API refinement, ownership, and worker transaction/dispatch design](../pre-development/technical-design.md) prepared for review.
  - [x] Codex owns engineering review and adopts the foundation/schema/API/runtime direction; the owner supplies no external reviewer.
  - [ ] Codex completes calendar/worker spikes and implementation/security/concurrency tests for the affected slices. This does not block starting foundation work.
- [x] PO/PM approves wireframe direction and a working bilingual content baseline.
  - [x] [Desktop/mobile/auth/editor/settings/modal wireframes](../pre-development/ux-wireframes.md) and [VI/EN copy deck](../pre-development/bilingual-content.json) drafted.
  - [x] Owner approved W-01..W-07 on 17/11/2026. Wording/styling refinement and final language/accessibility checks occur on working screens.
- [x] PO signs off high-risk proposed edge-case rules.
  - [x] [D-01..D-12 recommendations, examples, alternatives, and owners](../pre-development/decision-register.md) prepared.
  - [x] D-01..D-11 product recommendations approved by the owner as PO/PM on 17/11/2026; see [approval record](../pre-development/approval-record.md). D-12 implementation mechanisms belong to Codex; external costs/services are deferred.
- [ ] QA links automated tests to P0 stories.
  - [x] [QA plan](../pre-development/test-plan.md) and [machine-readable traceability](../pre-development/test-traceability.json) map all 16 P0 stories and all 26 UAT scenarios to planned assertions and suites; document integrity is checked automatically.
  - [ ] Implement/run the mapped business tests with each feature and link actual files. Existing scaffold smoke checks do not count as P0 business coverage.
- [x] PM establishes the delivery approach for this solo project.
  - [x] [Dependency sequence, sizing worksheet, and required capacity inputs](../pre-development/delivery-plan.md) prepared.
  - [x] Roles confirmed: owner is PO/PM; Codex is engineer. Use verified milestones; no staffed-team capacity estimate or fixed release date is assumed. A target date is optional owner input.

Checklist status updated on 17/11/2026 after explicit owner approval. See [the handoff package](../pre-development/README.md) for engineering work and later release decisions. Confirmed DEC-01..10 are unchanged; feature code has not started. No further owner product approval is needed for the current defaults/flows.
