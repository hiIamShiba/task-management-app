# M01–M06 review findings

The review covers `f8c4064..2aac382`, including the M06 fixes for toast timing and closing unchanged task editors. The seven findings below were left open when the milestones were merged into `main`.

The production build, static checks, 19 unit tests, 49 PostgreSQL integration tests, and 42 Chromium tests across desktop, tablet, and mobile passed on `2aac382`. The findings come from reviewing the diff against the project standards and milestone requirements.

The follow-up on `codex/m01-m06-fixes` addresses all seven findings. The [PostgreSQL integration tests](../tests/integration) cover queue failure parity, login refunds, workspace pagination, and resource ownership. The [Chromium tests](../tests/e2e) cover profile conflict recovery, deleted links, and the signed-in drawer in Vietnamese and English.

## Correctness and standards

### P2 — Password reset can disclose account existence during a mail-queue failure

The reset service returns early for an unknown address. A request for an existing address reaches the mail outbox and can receive a different public response if the write fails. Use a shared intake outcome for valid reset requests and preserve the requirement for durable mail enqueueing. Add an integration test for both account states during a queue failure. [Reset service](../src/server/auth/password-reset.ts#L22) · [Response handling](../src/server/auth/handlers.ts#L86) · [Authentication requirements](pre-development/technical-design.md#L62)

### P2 — Task pagination ignores `CURSOR_SECRET`

The task collection API and the server-rendered workspace sign cursors with `AUTH_SECRET`. Rotating `CURSOR_SECRET` has no effect. An authentication secret that meets the byte-length check but falls below the cursor codec's character minimum can also break Inbox loading. Use the validated `CURSOR_SECRET` in both entry points and verify that a cursor issued by the workspace works with the API. [Task collection API](../src/server/api/resource-handlers.ts#L58) · [Task workspace](../src/components/tasks/task-workspace.tsx#L52) · [Environment validation](../src/server/env.ts#L25)

### P2 — Password verification saturation consumes login attempts

Login reserves a rate-limit attempt before verifying the password. If all password hashing slots are busy, verification returns a rate-limit error and the attempt stays charged even though the credentials were never checked. Refund the reservation when verification cannot run and retain charges for failed credential checks. [Login handler](../src/server/auth/handlers.ts#L153) · [Password verification](../src/server/auth/password.ts#L14) · [Login limits](api-foundations.md#L19)

### P3 — Workspace components import the database pool

The account and task workspace components acquire the database pool directly. Move pool acquisition behind server-side service entry points so the UI follows the documented module boundary. [Account workspace](../src/components/account/workspace.tsx#L26) · [Task workspace](../src/components/tasks/task-workspace.tsx#L32) · [Module boundary](pre-development/technical-design.md#L19)

## Milestone requirements

### P2 — Profile version conflicts leave Save stuck

If another tab updates the profile first, subsequent saves still send the old version. Reloading the page clears the user's draft. Add a way to fetch the current profile version and reconcile it with the draft so the user can review and retry the save. [Profile form](../src/components/account/profile-form.tsx#L25) · [M03 conflict and reload requirements](mvp-v1-plan.md#m03--build-the-bilingual-responsive-shell) · [Draft preservation](pre-development/ux-wireframes.md#L122)

### P2 — Deleted task and list links lack localized recovery

Opening an unavailable task or list falls through to the framework's default 404 page. Add a workspace not-found page that uses the current language and provides a link back to Inbox. [Task workspace](../src/components/tasks/task-workspace.tsx#L42) · [Unavailable-item requirements](pre-development/ux-wireframes.md#L124)

### P2 — Signed-in mobile navigation lacks the specified drawer

The authenticated workspace displays its navigation and personal lists inline on mobile. The preview contains the drawer behavior. Bring the labeled drawer to the signed-in workspace and verify the active-view indicator and focus restoration at 360px. [Workspace navigation](../src/components/account/workspace.tsx#L43) · [Mobile navigation requirements](pre-development/ux-wireframes.md#L45)
