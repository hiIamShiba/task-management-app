# 07 — Test Plan and UAT Scenarios

Approval update, 17/11/2026: D-01..D-11 defaults and W-01..W-07 UX direction are accepted by the owner as PO/PM; see [the approval record](../pre-development/approval-record.md). Proposed collision/offset/anchor/timezone cases use those accepted expectations. [QA traceability](../pre-development/test-plan.md) defines the planned assertions; owner approval does not mean tests or UAT have passed.

## 1. Test approach
Levels: unit (calendar and validation), integration (DB, queue), API (auth/ownership), E2E (browser), user acceptance (business workflows). Prioritize timezone boundary, concurrent scheduler retries and deleted series safety. Use fixed clocks for deterministic date tests.

## 2. UAT scenarios
| ID | Test | Expected |
|---|---|---|
| UAT-01 | Unauthenticated user opens /app/today | Redirect/login; no task data |
| UAT-02 | User A requests User B task ID | Cannot access, edit, delete |
| UAT-03 | Create task with title only | Saved in Inbox with defaults |
| UAT-04 | Create task with due_date only | Saved; reminder offset unavailable |
| UAT-05 | Add due_time + select 30m/1h/2h reminder | Three scheduled reminders |
| UAT-06 | Remove due_time from timed task | Reminders cleared/cancelled |
| UAT-07 | Complete parent with 3 incomplete descendants | All 4 completed in one business operation |
| UAT-08 | Complete child independently | Parent state unchanged |
| UAT-09 | Daily Summary at default 06:00 | Today/This Week, priority descending |
| UAT-10 | Change digest time from 06:00 to 07:30 | Subsequent digest at new local time, no duplicate |
| UAT-11 | Browser denies push permission | UI explains limitation; app data remains usable |
| UAT-12 | Weekly Mon/Wed/Fri recurring; Monday incomplete | Wednesday occurrence generated after Monday due; Monday still incomplete |
| UAT-13 | Every 2 weeks recurrence | Same anchor cycle; no intermediary week occurrences |
| UAT-14 | Every 3 weeks recurrence | Correct dates based on start anchor |
| UAT-15 | Monthly day 31, policy skip | No occurrence in April/June/Sept/Nov/February |
| UAT-16 | Monthly day 31, policy last-day | April occurrence on Apr 30; Feb on last valid date |
| UAT-17 | Choose 29,30,31 then save without popup choice | Cannot save before policy confirmed |
| UAT-18 | Month with 30+31 mapped last-day | No duplicate same-day instance under proposed collision rule |
| UAT-19 | Retry scheduler after instance created | No duplicate occurrence |
| UAT-20 | Delete list with recurring tasks and queued jobs | All removed; no further instance/notification |
| UAT-21 | Filter/search by status/list/priority | Correct user-owned results |
| UAT-22 | Switch VI/EN | All labels, errors, notifications localized |
| UAT-23 | Device width 360px | Core operations accessible without horizontal overflow |
| UAT-24 | Date-only task crosses midnight in user timezone | Becomes overdue only after date ends |
| UAT-25 | User edits timed due date after scheduling reminders | Old reminders cancelled; only new ones fire |
| UAT-26 | Run recurring engine after downtime | Catch-up correctly generates eligible slots, avoids duplicate |

## 3. Detailed high-risk cases
### UAT-12
Given weekly recurrence Mon/Wed/Fri, Monday instance due passed but not completed; When scheduler evaluates next valid slot; Then Wednesday instance is created and Monday remains incomplete; And no mutation to Monday state.

### UAT-17
Given Monthly with day 31 selected; When Save clicked without choosing skip/last-day; Then required policy modal appears and series isn't saved; When user chooses policy and confirms; Then series is saved with chosen policy.

### UAT-20
Given list L with active series S and pending scheduled jobs; When owner confirms delete L; Then L/tasks/subtasks/series removed or tombstoned; And stale jobs do nothing even under concurrency; And no new task from S appears after delete committed.

## 4. Non-functional verification
- Authorization negative tests on every ID endpoint.
- Concurrency: multiple worker instances attempt same series slot.
- Notification retries must not emit duplicate successful sends where provider supports deduplication; if not, measure/log at-least-once risk.
- Local timezone tests: Asia/Ho_Chi_Minh, America/New_York DST, Europe/Berlin DST.
- Accessibility: keyboard-only create/edit/delete modal, focus trap, translated aria labels.
- Security: injection, XSS, CSRF session strategy, login rate limits.

## 5. UAT exit criteria [PROPOSED]
All P0 scenarios pass; zero open critical/high defects; no known data loss or cross-user leakage; recurring & delete concurrency tests green; notification limitations documented; PO signs off release checklist.
