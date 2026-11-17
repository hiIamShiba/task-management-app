# Low-fidelity UX handoff

Status: **UX direction approved by the project owner as PO/PM on 17 November 2026**; see [the approval record](approval-record.md). These are wireframes and interaction/state specifications, not implemented product screens. Text keys resolve through [bilingual-content.json](bilingual-content.json). D references point to the accepted decision register. Wording and detailed visual styling can be refined during implementation, with final language/accessibility review on working screens.

## W-01 — Desktop shell and planning views

```text
+-----------------------------------------------------------------------+
| Task Management                          Search [____________] Profile |
+-----------------+--------------------------------+--------------------+
| Inbox           | Today                         | Task details       |
| Today *         | [Task title____________] [Add] | Title              |
| Upcoming        | Status [All v] Priority [All v]| Description        |
| Completed       | Sort [Due date v]              | List [Inbox v]     |
| Dashboard       |                                | Priority [Medium v]|
|                 | [ ] Example task    High 14:30 | Due date [_____]   |
| Lists      [+]  | [ ] Example task       No time | Time     [_____]   |
| Personal   [...]|                                | [Save] [Cancel]    |
|                 | [Load more]                    |                    |
| Settings        |                                |                    |
+-----------------+--------------------------------+--------------------+
```

Navigation follows the baseline sitemap. The details pane appears only when a task is opened. No task data is rendered before authentication; expired sessions route to login with a safe return path. Search/filter changes show loading, results count, no-results state, and retry on errors. State changes are announced to screen readers. Pagination appends results through a named Load more action rather than unbounded hidden loading.

Inbox uses D-02 membership semantics; Today/Upcoming/Completed use D-04. Custom lists share the task-list layout. Completed rows expose Reopen; completed tasks are excluded from active views unless a filter explicitly asks for them. Dashboard uses three labeled counts (active/completed/overdue) plus the same scope filters; no analytics beyond the baseline.

## W-02 — Mobile at 360px

```text
+----------------------------------+
| [Menu] Today          [Search]    |
| [Task title_____________] [Add]   |
| [Filters] [Sort: Due date v]      |
|                                  |
| [ ] Example task                 |
|     High                 14:30    |
| [ ] Another task                 |
|     Medium               No time |
|                                  |
| [Load more]                      |
+----------------------------------+
```

Menu opens a labeled navigation drawer with current view marked. Search and filters expand inline. Opening a task replaces the list with a full-screen editor and Back action; preserve unsaved changes through a discard confirmation. All controls fit at 360px and use at least 44px touch targets; long titles wrap instead of truncating away their entire meaning. Keyboard focus returns to the triggering row/action when drawers/dialogs close.

## W-03 — Task editor and reminder states

```text
+------------------------------------------------+
| Task details                            [Close] |
| Title *       [______________________________] |
| Description   [______________________________] |
| List          [Inbox v]   Priority [Medium v]   |
| Status        [To do v]                         |
| Due date      [YYYY-MM-DD]  Time [HH:mm]         |
| Reminders     [ ] At due   [ ] 15m [ ] 30m      |
|               [ ] 1h      [ ] 2h  [ ] 1d       |
| Repeat        [Off v]                          |
| Subtasks      [______________________] [Add]    |
| [ ] Example child                              |
| [Delete task]                  [Cancel] [Save] |
+------------------------------------------------+
```

Title is the only required quick-create field. Show required/length errors beside the input and retain the user's input on server errors. Time is unavailable until a date exists. Reminders appear only with date+time. Removing time clears offsets and announces `reminder.cleared`; clearing date also clears time and offsets. D-10 governs defaults and subtree behavior. Form saving exposes a pending state, prevents duplicate clicks, and keeps fields recoverable after a failed request.

For recurring instances, show a read-only series badge and distinct Edit occurrence / Edit series actions. Do not make an ordinary Save silently edit the series. Complete parent shows that descendants will complete; Reopen affects only the selected task under D-08/D-10. A version conflict shows `error.conflict` with Reload; it never silently overwrites newer content.

## W-04 — Repeat editor and required missing-day policy

```text
Weekly:   Every [1 v] week(s)   [M] [T] [W] [T] [F] [S] [S]
          Start date [________]  Time [optional]
Monthly:  Days [1] ... [28] [29] [30] [31]
          Start date [________]  Time [optional]
Preview:  Next dates computed using selected timezone and policy

+----------------------------------------------------+
| Some months do not have the selected date           |
| ( ) Skip months without this date                   |
| ( ) Use the last day of the month                   |
| Example: April 31 becomes April 30.                 |
|                                [Cancel] [Confirm]  |
+----------------------------------------------------+
```

Weekdays have full accessible names even when visually abbreviated; ISO Monday=1. Require at least one selected day. Weekly interval offers exactly 1/2/3. Any monthly day >=29 opens the policy modal before save; no policy is selected implicitly. Cancel returns to the unsaved editor. Confirm persists policy. Changing selected monthly days requires re-confirmation when policy is necessary, including when a prior policy existed. Preview and validation agree with D-06/D-07; preview creates no tasks. For multi-day last-day collisions show one effective date. Invalid start date highlights the date and selected days; never shift it silently.

## W-05 — Destructive confirmation

```text
+----------------------------------------------------+
| Delete list?                                       |
| This permanently deletes {count} tasks, subtasks,   |
| and recurring schedules in this list.              |
| This cannot be undone.                             |
|                             [Cancel] [Delete list] |
+----------------------------------------------------+
```

Open with current owned count (including descendants), set initial focus to Cancel, and trap focus. Revalidate version on submit. When counts change, refresh confirmation and require a fresh action. A pending deletion is visibly busy; only committed success routes to Inbox and announces `list.deleted`. Errors keep the dialog usable. Inbox has no Delete action and direct requests remain protected. Distinguish occurrence deletion from series deletion with the corresponding copy and D-03 retention explanation; do not reuse the list-deletion warning for all three.

## W-06 — Profile, language, notifications, and digest

```text
Settings
  Profile:       Display name [____]  Timezone [IANA zone v]
  Language:      ( ) Tieng Viet / Vietnamese   ( ) English
  Notifications: Daily summary [On/Off]   Time [06:00]
                 Current timezone: {timezone}
                 Browser push: {permission status}
                 [Enable browser notifications]
                 [Save]

Daily summary
  Today       {count}  [up to five unfinished tasks by priority]
  This week   {count}  [up to five unfinished tasks by priority]
  [View all]
```

Language choice persists after save and updates labels/date formatting; the application root lang follows it. Timezone is visible in scheduling settings and prompts the impact explained in D-05. Preserve in-progress edits until save succeeds. Notifications permission is requested only after the named user action; permission denied, unsupported browser, unsubscribed device, and temporary registration error have distinct explanations. Never show a fake permission toggle or a delivered state based on the send request.

In-app summary remains available under approved D-11 even if browser push is denied. Today and This week sections are disjoint; hide no tasks silently when only five are previewed (show total and View all). Sunday can have an empty This week section. Link notifications to their task after login; deleted/unavailable tasks show `error.notFound` and a route back to Inbox. Consent, delivery defaults, fallback placement, and timezone behavior follow accepted D-05/D-11.

## W-07 — Authentication proposal

```text
Login                      Register                   Reset password
Email [____________]       Display name [________]    Email [___________]
Password [_________]       Email [_______________]    [Send reset link]
[Log in]                   Password [____________]    Generic confirmation
[Forgot password?]         [Create account]
[Create account]           Generic check-email state  New password [____]
                                                     [Reset password]
```

Registration/reset follow accepted D-01. Add language choice before login; use autocomplete=email/current-password/new-password appropriately. Login errors reveal no account existence; registration/reset request confirmation is generic. After registration, no automatic session is created. New and existing addresses receive the appropriate access instructions by email. Reset confirmation handles expired/used tokens without exposing token text and routes to login after success. Mail delivery problems have retry/support copy without claiming an email was delivered.

## State and content coverage

| Screen / route                                       | Normal and empty                                 | Loading/error/recovery                                          | Wireframe |
| ---------------------------------------------------- | ------------------------------------------------ | --------------------------------------------------------------- | --------- |
| /login, /register, /forgot-password, /reset-password | Auth form, generic request confirmation          | Pending, generic credentials failure, rate limit, expired reset | W-07      |
| /app/inbox, /app/lists/:id                           | Task rows; Inbox/list empty + Add                | Skeleton/status; unavailable list; retry                        | W-01/02   |
| /app/today, /app/upcoming, /app/completed            | Filtered rows; localized per-view empty          | No results; retry; stale session                                | W-01/02   |
| Task editor                                          | Field data, no subtasks                          | Inline validation, conflict, unsaved changes                    | W-03      |
| Repeat and policy modal                              | Weekly/monthly selection, preview                | Missing day/policy/start mismatch; cancel retains edits         | W-04      |
| Delete dialogs                                       | Accurate counts and warning                      | Refresh changed counts; retry; protected Inbox                  | W-05      |
| /app/dashboard                                       | Scoped active/completed/overdue counts, all zero | Loading; retry                                                  | W-01      |
| /app/settings/profile, /language, /notifications     | Current values and defaults                      | Save failure; timezone impact; permission states                | W-06      |
| In-app summary and task deep-link                    | Grouped content; empty sections                  | Permission fallback; deleted task; login redirect               | W-06      |

Catalog coverage is the working copy deck for the approved flows, not a claim that the unimplemented app is fully translated. Require key/placeholder parity automatically; review Vietnamese wording and keyboard/screenreader behavior on working screens. Relevant product rules and UX direction are now agreed; acceptance evidence is still required for implementation.
