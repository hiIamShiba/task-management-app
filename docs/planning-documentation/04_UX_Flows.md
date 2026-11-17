# 04 — UX Specification & User Flows

UX direction W-01..W-07 and product defaults D-01..D-11 are approved by the project owner as PO/PM on 17/11/2026. See [approved wireframes](../pre-development/ux-wireframes.md) and [approval record](../pre-development/approval-record.md). Detailed visual styling and wording may be refined during implementation; final language/accessibility checks occur on working screens.

## 1. Sitemap
```
/login
/register                 [APPROVED D-01]
/forgot-password          [APPROVED D-01]
/reset-password           [APPROVED D-01]
/app
  /inbox
  /today
  /upcoming
  /lists/:listId
  /completed
  /dashboard
  /settings/profile
  /settings/notifications
  /settings/language
```

## 2. Layout
Desktop: left nav (Inbox, Today, Upcoming, Lists, Completed, Dashboard), central task list, optional task details drawer. Mobile: compact navigation, list, bottom/right floating Add control; task editor as full-screen dialog. Task title always visible.

## 3. Task editor
Fields: title [required], description, list, priority, status, due date, optional time, reminder (only dated+timed), recurring toggle, repeat type/interval/weekdays/month days, subtasks. Disable saving invalid schedule; show inline validation. If user removes due_time, clear reminder selections with explicit helper message.

## 4. Flow F-01: Quick create
Login -> Inbox/Today -> Add task -> type title -> Save -> task immediately displayed -> optional edit details.

## 5. Flow F-02: Complete parent
Open parent -> Mark complete -> BE cascades descendants -> UI updates all status/completed_at -> undo/reopen action available (reopen behavior proposed: only parent).

## 6. Flow F-03: Delete list
Select list -> More -> Delete -> confirmation ('List and all tasks and recurring schedules will be permanently deleted') -> Confirm -> backend cancels series/jobs and deletes children atomically -> route to Inbox -> toast.

## 7. Flow F-04: Reminder
Set due_date -> optionally due_time -> If time exists, reveal Reminder offsets -> save -> schedule pending jobs. If time removed, hide/clear reminder. On notification click open task if authenticated (otherwise login then redirect).

## 8. Flow F-05: Weekly recurring
Enable Repeat -> Weekly -> Choose every 1/2/3 weeks -> pick >=1 weekdays -> select initial due_date/time -> Preview future slots [PROPOSED] -> Save.

## 9. Flow F-06: Monthly recurring on 29/30/31
Enable Repeat -> Monthly -> choose one/more days. If any day in 29,30,31 -> show **policy modal** (required before save):
- Title VI: 'Ngày lặp không tồn tại ở một số tháng'. EN: 'Some months do not have the selected date'.
- Radio A: 'Bỏ qua những tháng không có ngày này' / 'Skip months without this date'.
- Radio B: 'Chuyển sang ngày cuối tháng' / 'Use the last day of the month'.
- Preview using e.g. April 30 for day 31.
- Cancel => user returns to editor (not saved); Confirm => persist `missing_day_policy` per recurring series.
- When user changes monthly days afterward, re-check and re-confirm if policy now necessary.

## 10. Flow F-07: Daily Summary settings
Settings -> Notifications -> Daily Summary -> time selector defaults 06:00 -> timezone visible -> optional push permission request after user action -> Save -> success. Do not claim push delivery when browser denies permission; show browser-specific limitation.

## 11. Screens & states
| Screen | Normal | Empty | Error |
|---|---|---|---|
| Inbox | tasks in the system Inbox, including dated tasks | 'Inbox trống' + Add | retry |
| Today | unfinished tasks due on the current user-local date | 'Không có việc hôm nay' | retry |
| Upcoming | unfinished tasks due after today, sorted by due date | 'Chưa có deadline' | retry |
| List | tasks | create first task | deleted/unavailable |
| Detail | editable fields | — | validation/conflict |
| Settings | current preference | default locale/timezone | permission unavailable |
| Dashboard | cards | 0 counters | retry |

## 12. i18n & a11y
Resource-key based translations (`task.add`, `reminder.dailySummary`); localized date/time/weekday and 12/24h preference per locale. Do not hardcode VI text into backend event codes. Server sends keys/parameters; client renders language where possible; push rendered using user current locale. Input labels, focus management in modal, screenreader alerts for validation, touch targets >=44px [PROPOSED].
