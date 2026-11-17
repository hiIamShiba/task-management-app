# Pre-development handoff

Updated on 17 November 2026. The project owner is the sole PO/PM; Codex is the engineer. **Product defaults D-01..D-11 and UX direction W-01..W-07 are approved**, as recorded in [the approval record](approval-record.md). DEC-01..10 remain unchanged. No further owner approval is needed for those defaults or flows.

| Checklist item                   | Current evidence and status                                                                                             | Remaining work / owner                                                                                                    |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Customer decisions               | DEC-01..10 plus accepted D-01..D-11                                                                                     | Future scope changes: PO/PM                                                                                               |
| Requirements alignment           | SRS/PRD/stories/UX/model/API/UAT updated to reference accepted decisions and engineering refinements                    | Keep documents synchronized with implementation: Codex                                                                    |
| Schema/API/worker architecture   | [Technical implementation direction](technical-design.md) adopted by Codex                                              | Migrations, security tests, calendar/worker spikes and race evidence: Codex; no external reviewer required from the owner |
| Wireframes and bilingual content | [W-01..W-07](ux-wireframes.md) direction approved; [VI/EN copy](bilingual-content.json) is the working content baseline | Wording/visual refinement and final working-screen language/a11y review: Codex + owner                                    |
| High-risk product rules          | [D-01..D-11](decision-register.md) accepted by PO/PM                                                                    | Implement and verify accepted behavior: Codex                                                                             |
| Automated P0 coverage            | [QA plan](test-plan.md) and [manifest](test-traceability.json) map 16 P0 stories and all 26 UAT scenarios               | Actual business tests are still planned; implement and run alongside features: Codex                                      |
| Capacity/release approach        | [Solo-project milestone plan](delivery-plan.md)                                                                         | No target date committed; dates are optional owner input, with release readiness determined by evidence                   |

## Readiness by slice

| Slice                        | Current readiness                                       | Engineering work still required                                                      |
| ---------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Local foundation             | Setup verified                                          | Maintain checks and infrastructure                                                   |
| Authentication and ownership | Product/UX inputs accepted; engineering design selected | Implement migrations, sessions, onboarding and owner-isolation tests                 |
| Tasks/lists/subtasks         | Defaults and interactions accepted                      | CRUD, subtree transactions, deletion and acceptance tests                            |
| Planning views               | Date/view semantics accepted                            | Queries, pagination, timezone behavior and tests                                     |
| Recurrence/notifications     | Product rules and UX accepted                           | Validate calendar/worker protocols with spikes, then implement and test automation   |
| Release                      | Acceptance plan prepared                                | Full P0/UAT evidence, operator/service configuration, final owner release acceptance |

The Definition of Ready applies per slice. Engineering validation for automation is not an additional PO approval or a blocker to foundation implementation. Current product approval does not imply that tests passed, migrations exist, or the application is ready for release. This documentation update does not start feature code.

Run `npm run check:handoff` to verify P0/UAT and requirement references, VI/EN key/placeholder parity, local document links, and files marked as implemented automation. The command validates documentation integrity, not product acceptance results.
