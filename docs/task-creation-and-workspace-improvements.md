# Task creation and workspace improvements

**Status** — Proposed work, 28 November 2026.

## Create task specification

**Create task** opens a draft for one task. Place the button beside the view heading. Use the task-editor panel on desktop and the full-screen editor on mobile. Opening the form makes no database write.

| Entry point           | Initial list       | Initial due date                                                                                 |
| --------------------- | ------------------ | ------------------------------------------------------------------------------------------------ |
| Inbox                 | Inbox              | None                                                                                             |
| Custom list           | Current list       | None                                                                                             |
| Today                 | Inbox              | Today in the user's saved timezone                                                               |
| Upcoming              | Inbox              | None. Explain beside the date field that choosing a future date puts an active task in Upcoming. |
| Global Completed view | No creation button | —                                                                                                |

| Field               | Behavior                                                                                                                         |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Title               | Required. Reject empty or whitespace-only titles. Apply the existing 200-character limit.                                        |
| Description         | Optional, up to 10,000 characters.                                                                                               |
| List                | Preselect the entry-point default. Allow selection of Inbox or another list the user owns.                                       |
| Priority and status | Default to Medium and To do. Both are editable before saving.                                                                    |
| Due date and time   | Both optional. Enable time after the user selects a date. Show the timezone used for the deadline.                               |
| Reminders           | Enable the existing choices when both date and time are set. Clearing either clears dependent reminders and explains the change. |

**Saving and closing**

1. Submit all fields together when the user chooses **Create task**. Prevent duplicate submissions while the request is pending.
2. On success, close the form, refresh the view, and confirm the task and destination. If the current view or filters hide the task, include **Open task** in the confirmation.
3. On a validation error, identify and focus the invalid field. On a save error, retain all entries and allow retry.
4. Cancel, Escape, and the editor's close or back control dismiss an untouched form immediately. After a change, offer **Keep editing** and **Discard draft**. Keep editing preserves every entry. Discard draft returns focus to the originating button.

Recurring tasks use the existing **Add recurring task** flow. Users can add subtasks after saving the parent.

## Quick add specification

| Decision                 | Behavior                                                                                                                                                                 |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Placement                | Put a compact title field and **Add task** button directly beneath the displayed task rows in Inbox and custom lists. Show it in empty lists too.                        |
| Visibility               | Show Quick add on a list's active-task view. Hide it on Today, Upcoming, global Completed, and a list's Completed tab.                                                   |
| Destination and defaults | Save to the containing list with Medium priority, To do status, and no deadline or reminders. Search and filter values do not become task attributes.                    |
| Submission               | Enter and **Add task** perform the same action. Apply the full form's title validation and prevent duplicate submissions while saving.                                   |
| Success                  | Clear the input, keep focus there for the next title, refresh the rows in the current sort order, and announce success. If a filter hides the task, offer **Open task**. |
| Failure                  | Retain the title, show an error beside the input, and allow retry.                                                                                                       |

### Shared acceptance case

In a custom list, add three titles consecutively using only the keyboard. Create a fourth task with a deadline and reminder through **Create task**. Verify that all four appear in the intended list and that the fourth has the chosen deadline and reminder after reload. Exercise both creation paths in English and Vietnamese, on desktop and at 360 px width.

## Agent implementation plan

Assign one group per agent. Groups **A–G can start in parallel**. Tasks within each group run in numbered order. **H** joins A and B. **I** starts after C, D, E, F, G, and H finish.

### A. Full creation form

1. Check the create API against each field and validation rule above.
2. Reuse existing task editor fields, controls, and validation where practical.
3. Build the draft form with entry-point defaults, discard protection, and a single save operation.
4. Verify untouched cancellation, draft retention, failed saves, duplicate clicks, and persisted values. Deliver the component for B to mount.

### B. Task-board entry points and Quick add

1. Place **Create task** beside the heading on the specified views.
2. Move inline entry beneath the task rows and apply the visibility rules.
3. Implement Enter-to-add, repeated keyboard entry, and filter-aware feedback.
4. Provide entry-point defaults, board refresh, and the **Open task** confirmation for both creation paths.
5. Verify empty, populated, filtered, and paginated lists.

### C. Recurring-task draft protection

1. Reproduce draft loss by entering a title, selecting Monthly and day 15, and pressing Escape.
2. Guard dismissal of a changed draft through every editor dismissal control.
3. Preserve the schedule, reminders, and subtask entries when the user chooses to keep editing.
4. Verify save, discard, and keep-editing behavior for both new and existing series.

### D. Actionable overdue Dashboard count

1. Match the Dashboard's definition of overdue, including date-only and timed deadlines.
2. Provide a destination listing the matching tasks across lists.
3. Link **Overdue** to that destination and carry over applicable Dashboard filters.
4. Verify the count matches the results and that browser Back restores the Dashboard filters.

### E. Preview accuracy and keyboard focus

1. Reproduce the Windows WebKit focus failure after discarding an edit to a Vietnamese sample task. See [QA-02 in the owner UAT record](m18-owner-uat-checklist.md).
2. Return focus to the originating task row when discard completes.
3. Replace obsolete “later milestone” messages with wording that accurately describes the sample preview.
4. Repeat the failing sequence several times and check both languages.

### F. Subtask identification in lists

1. Determine which parent information is available to each task row.
2. Identify the parent of a subtask in flat lists, including when parent and child are both visible.
3. Check long titles, mobile layout, and accessible names. Verify existing counts and completion behavior.

### G. Background-worker verification

1. Reproduce the advisory-lock test failure while another disposable database is active.
2. Scope the assertion to the database or worker under test.
3. Investigate the separate daily-summary retry timeout. Determine whether the timeout comes from test timing or a delivery defect before choosing a fix.
4. Repeat both checks under contention, then run the full integration suite.

### H. Connect and test both creation paths

**Depends on A and B.**

1. Mount A's form at B's entry points.
2. Verify list and date defaults in Inbox, custom lists, Today, and Upcoming.
3. Exercise both paths with filters active, including **Open task** when a saved task is hidden.
4. Update tests that assume inline quick entry is available on Today.
5. Run the four-task keyboard acceptance case on desktop and mobile.

### I. Integrated acceptance

**Depends on C, D, E, F, G, and H.**

1. Integrate the completed groups and resolve shared-file changes.
2. Run the production build and the unit, integration, and browser suites.
3. Independently repeat the intermittent WebKit focus, worker-lock, and daily-summary checks.
4. Walk through the signed-in app with a fresh account in both languages.
5. Report verified outcomes, failures, and remaining release gaps.

## Handoff agreements

- Before coding, A and B agree on the form interface. B supplies the initial list, date, and timezone. A returns the saved task ID and destination. B owns refresh and confirmation.
- B owns placement on the task board. F owns the parent label inside task rows. D owns the overdue destination and Dashboard link. Keep changes to shared files scoped to those responsibilities.
- Each group delivers its own English and Vietnamese strings and targeted tests. H owns tests spanning both creation paths. I owns the combined run.
- Real mailbox delivery, device push receipt, native Safari, and VoiceOver require their respective environments. Track those checks separately from local acceptance.
