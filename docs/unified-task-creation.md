# Unified task creation

**Implemented and verified locally · 1 December 2026**

This specification revises the creation flows in [Task creation and workspace improvements](task-creation-and-workspace-improvements.md).

## Workspace controls

Use one labeled **+ Create task** button beside the view heading. Give it the workspace's filled primary color, a contrasting label, and a visible focus ring. On narrow screens allow it to wrap directly below the heading, above the filters. Remove the separate recurring-task launcher. Show the primary action in Inbox, custom lists (including their Completed tab), Today, and Upcoming. The global Completed view has no creation entry point.

## Create task editor

Open the existing desktop panel or mobile full-screen editor with focus on the title. Put a visible **Repeat** selector beside the scheduling fields. Its choices are **Does not repeat** (default), **Weekly**, and **Monthly**. Changing it updates the same editor in place. The footer action reads **Create task** in all three cases.

| Selection       | What the user sees and saves                                                                                                                                                       |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Does not repeat | Standard task fields, including editable status and an optional due date. Saving creates one task.                                                                                 |
| Weekly          | The date becomes the required **Start date**. Choose every one, two, or three weeks and one or more weekdays. Show the upcoming dates before saving.                               |
| Monthly         | Choose a start date and one or more days of the month. When a selected day can be missing, ask whether to skip that month or use its last day. Reflect that choice in the preview. |

Use the current list as the destination, or Inbox when launched from Today or Upcoming. Today supplies today's date in the account timezone. Other entry points open with the date blank. Carry the title, description, list, priority, date, optional due time, and eligible reminders across repeat choices. For a series, prefill its editable timezone from the account and allow template subtasks. Show status only for a one-time task since generated occurrences start as To do. Preserve the one-time status and schedule-specific edits if the user switches back during the same draft. Submit only fields for the final selection.

Require the start date to match the selected repeat rule. A clock time is optional for a date-only series. A reminder requires a timed deadline. Explain invalid choices beside the relevant control. Opening the editor, changing Repeat, and previewing dates make no writes. Saving a repeating task creates the series and its first occurrence together. Refresh the board and confirm the result, with **Open task** for a first occurrence hidden by the current view or filters.

Protect the whole draft on dismissal and session expiry. A failed save keeps the entries available for retry. Disable repeat submission while saving. Return focus to the launcher after dismissal.

## Quick add inside a list

Place a single left-aligned **+** immediately below the last displayed task, including in an empty active list. At rest, show a 14 px glyph in a roughly 24 px transparent square with a faint outline. Keep the glyph legible and visible without hover. Provide a 44 px touch target around the square and a distinct keyboard focus ring. Give it a localized accessible name such as **Add task to Inbox**. This control belongs to active Inbox and custom lists only.

Activating the plus reveals a title field in place and focuses it. Enter or a compact checkmark labeled **Save task** submits a one-time task to that list with the existing quick-add defaults. After success, clear the field and keep focus there for the next title. Escape collapses it and returns focus to the plus. Preserve unfinished text on collapse and reopen it automatically after session recovery. Validation and save errors keep the field open with its text intact.

## Implementation plan

1. **Unify the entry points.** In `task-board.tsx` remove the recurring-create launcher and its modal state. Style the heading action in `globals.css` and retain the existing list and date defaults.
2. **Compose the editor.** In `task-create.tsx` and `task-fields.tsx` add the Repeat selector and conditional fields. Extract schedule, preview, missing-day policy, and template-subtask controls from `recurrence-editor.tsx` for reuse by creation and series editing. Extend `creation-draft.ts` to recover the repeat selection and values, treating older full drafts as one-time tasks.
3. **Connect saving and feedback.** Route a one-time draft to the existing tasks endpoint and a repeating draft to the existing recurrence-series endpoint. Use the returned first instance for board feedback. Reuse existing validation and discard handling. The design requires no database migration.
4. **Reduce Quick add to the plus.** Update the inline QuickTask form and workspace styles, including expanded, pending, error, and focus states. Add English and Vietnamese labels for both flows.
5. **Verify through the workspace.** Update task-creation, recurrence, and responsive browser tests. Check both languages on desktop and at 360 px width. Cover the view visibility rules, one-time creation after switching Repeat off, weekly and monthly previews versus saved dates, one first occurrence, editing an existing series, draft recovery, and filtered success feedback. Add three consecutive quick tasks using only the keyboard and verify their list after reload. Check touch activation and focus return on collapse.
