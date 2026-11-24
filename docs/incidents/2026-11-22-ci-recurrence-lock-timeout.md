# Monthly recurrence integration timeout

## What happened

On November 22, 2026, CI failed during `npm run test:integration` on the M13 monthly recurrence and M14 deadline reminders branches. Both runs passed static checks and unit tests. The integration failure prevented the browser tests from running. [M13 CI #16](https://github.com/hiIamShiba/task-management-app/actions/runs/45032541183) · [M14 CI #18](https://github.com/hiIamShiba/task-management-app/actions/runs/45032642024)

## Cause

The monthly catch-up integration test passed one claim to two workers. The first worker acquired the owner advisory lock and locked the job row during recurrence generation. The second worker failed to acquire the owner lock and tried to defer the claim with a blocking `UPDATE`. PostgreSQL cancelled that update after five seconds with `55P03` while waiting on `app.notification_jobs`. [M13 job log](https://github.com/hiIamShiba/task-management-app/actions/runs/45032541183/job/137239064786#step:9:1) · [M14 job log](https://github.com/hiIamShiba/task-management-app/actions/runs/45032642024/job/137239382033#step:9:1)

## Fix and regression coverage

The worker's contention fallback selects the matching lease with `FOR UPDATE SKIP LOCKED` and updates it in the same statement. An unlocked claim without an outstanding handoff is deferred by one second. A locked claim stays with the active worker and remains eligible for normal recovery if its lease expires. [Queue code](../../src/server/automation/queue.ts)

The monthly catch-up test now pauses the first worker after it locks the job and requires the second worker to return before releasing the first. It then checks the generated dates and deduplication. The synchronized test reproduced the original `55P03` against PostgreSQL 18 before the fix. [Regression test](../../tests/integration/recurrence-generation.test.ts)
