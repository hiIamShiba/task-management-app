# Task creation and workspace review findings

All four findings are resolved. They come from the review of commit `35243a8` in [PR #2](https://github.com/hiIamShiba/task-management-app/pull/2). The [workspace plan](task-creation-and-workspace-improvements.md) defines the expected creation behavior.

## 1. P2 — Session expiry discards unsaved task entries

If a session expires while a user is composing a task, submitting redirects to sign-in. Returning to the workspace opens a blank form. This affects every field in the full editor and the title in Quick add. [Full creation form](../src/components/tasks/task-create.tsx) · [Quick add](../src/components/tasks/task-board.tsx)

**Acceptance check.** Expire the session before submission, sign back in as the same user, and retry. Verify that the full form retains the selected list, title, description, priority, status, deadline, and reminders. Repeat with a Quick add title. Signing in as a different user must keep the original draft private.

**Resolved.** The [browser acceptance suite](../tests/e2e/task-create.spec.ts) cleared the session before each submission, signed back in, verified every full-form field and the Quick add title, and confirmed each retry created one task. Signing in as a different account cleared the saved draft. Passed on desktop, tablet, and mobile Chromium.

## 2. P2 — Full-form confirmation can appear offscreen

Saving from the heading returns keyboard focus there, while the confirmation appears below the displayed rows. On a 50-row list, a visible task’s confirmation can expire after five seconds before the user sees it. When a filter hides the task, its **Open task** link also appears below those rows. [Task board](../src/components/tasks/task-board.tsx)

**Acceptance check.** From the heading on a long list, create one visible task and one hidden by a filter. Verify that the title and destination are visible near the heading after each save and that the hidden task’s link is easy to reach by keyboard. Quick add feedback should remain near its input.

**Resolved.** On a 50-row list, desktop, tablet, and mobile Chromium showed both full-form confirmations in the viewport. Tab reached the hidden task link, and Quick add feedback appeared beside its input.

## 3. API guide omits overdue results and parent titles

The collection endpoint supports `view=overdue` and `include_parent_titles=true`. The API guide omits both options. [API guide](api-foundations.md) · [Collection contract](../src/contracts/resources.ts)

**Acceptance check.** Document the overdue deadline rules and show how to request and read the optional `parent_titles` map, including a parent outside the current results.

**Resolved.** The API guide documents both deadline boundaries and shows how to read a direct parent title outside the results. The dashboard and hierarchy integration suites passed (9 tests).

## 4. Description validation is duplicated

The shared fields and both submit handlers independently enforce the 10,000-code-point description limit. A future change to one check could make the displayed error disagree with whether the form submits. [Shared fields](../src/components/tasks/task-fields.tsx) · [Create handler](../src/components/tasks/task-create.tsx) · [Edit handler](../src/components/tasks/task-details.tsx)

**Acceptance check.** Use the same validation rule for field feedback and submission in both editors. Verify that each accepts 10,000 Unicode code points and flags 10,001, including a description containing emoji.

**Resolved.** Both editors and the API contract use the same Unicode length rule. Desktop, tablet, and mobile Chromium verified that each editor persisted 10,000 emoji and flagged and focused the description at 10,001 code points.
