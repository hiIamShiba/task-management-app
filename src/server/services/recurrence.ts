import "server-only";
import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import type {
  RecurrenceCreate,
  RecurrencePatch,
} from "../../contracts/recurrence.ts";
import { mondayOf } from "../../recurrence/weekly.ts";
import { ApiError } from "../api/errors.ts";
import { requireVersion } from "../api/preconditions.ts";
import {
  lockOwnedResources,
  withAutomationOwnerTransaction,
  withReadSnapshot,
} from "../db/transaction.ts";
import { validateTimezone } from "../db/timezone.ts";
import { findOwnedList } from "../repositories/lists.ts";
import { findOwnedSubtree, findOwnedTask } from "../repositories/tasks.ts";
import {
  reserveOccurrence,
  saveCursor,
  scheduledBoundary,
} from "../recurrence/generation.ts";
import {
  cancelSeriesJobs,
  findSeries,
  queueSeries,
  readSeries,
  replaceTemplateSubtasks,
  ruleColumns,
} from "../recurrence/repository.ts";
import { auditResource, cancelResourceWork } from "./resource-deletion.ts";
import { resolveReminderOffsets } from "./reminders.ts";

export function createRecurrenceService(
  pool: Pool,
  authorize?: (client: PoolClient) => Promise<void>,
) {
  function write<T>(owner: string, action: (client: PoolClient) => Promise<T>) {
    return withAutomationOwnerTransaction(pool, owner, async (client) => {
      await authorize?.(client);
      return action(client);
    });
  }

  async function lockSeries(
    client: PoolClient,
    owner: string,
    id: string,
    ifMatch: string | null,
  ) {
    const row = await findSeries(client, owner, id);
    await lockOwnedResources(client, owner, {
      lists: [row.list_id],
      series: [id],
    });
    requireVersion(ifMatch, row.version);
    return row;
  }

  return {
    read: (owner: string, id: string) =>
      withReadSnapshot(pool, async (client) =>
        readSeries(client, owner, await findSeries(client, owner, id)),
      ),
    create: (owner: string, input: RecurrenceCreate) =>
      write(owner, async (client) => {
        const list = await findOwnedList(client, owner, input.list_id);
        await lockOwnedResources(client, owner, { lists: [list.id] });
        const timezone = await validateTimezone(client, input.timezone);
        const id = randomUUID();
        await client.query(
          `INSERT INTO app.recurrence_series
           (id, user_id, list_id, template_title, template_description, template_priority, template_due_time,
            timezone, frequency, interval_weeks, weekdays, month_days, missing_day_policy, start_date, anchor_week_start,
            template_reminder_offsets)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
          [
            id,
            owner,
            list.id,
            input.template.title,
            input.template.description ?? null,
            input.template.priority ?? "medium",
            input.template.due_time ?? null,
            timezone,
            input.rule.frequency,
            ...ruleColumns(input.rule),
            input.start_date,
            input.rule.frequency === "weekly"
              ? mondayOf(input.start_date)
              : null,
            resolveReminderOffsets(
              input.template.reminder_offsets_minutes,
              input.template.due_time ?? null,
            ),
          ],
        );
        const row = await findSeries(client, owner, id);
        const boundary = scheduledBoundary(row, input.start_date);
        if (!boundary)
          throw new ApiError("VALIDATION_ERROR", {
            start_date: { message_key: "error.invalidField", params: {} },
          });
        if (input.template_subtasks?.length)
          await replaceTemplateSubtasks(
            client,
            owner,
            row,
            input.template_subtasks,
          );
        const first = await reserveOccurrence(
          client,
          owner,
          row,
          input.start_date,
          boundary,
        );
        if (!first.task)
          throw new Error("Initial recurrence slot already exists");
        await saveCursor(client, owner, id, input.start_date, first.boundary);
        await queueSeries(client, owner, row, first.boundary);
        return {
          series: await readSeries(
            client,
            owner,
            await findSeries(client, owner, id),
          ),
          first_instance: await findOwnedTask(client, owner, first.task.id),
        };
      }),
    patch: (
      owner: string,
      id: string,
      input: RecurrencePatch,
      ifMatch: string | null,
    ) =>
      write(owner, async (client) => {
        const row = await lockSeries(client, owner, id, ifMatch);
        const template = input.template;
        if (input.rule && input.rule.frequency !== row.rule.frequency)
          throw new ApiError("VALIDATION_ERROR", {
            "rule.frequency": { message_key: "error.invalidField", params: {} },
          });
        const rule = ruleColumns(input.rule ?? row.rule);
        const dueTime =
          template?.due_time === undefined
            ? row.template_due_time
            : template.due_time;
        const offsets = resolveReminderOffsets(
          template?.reminder_offsets_minutes,
          dueTime,
          row.template_reminder_offsets,
        );
        const revision =
          JSON.stringify(rule) !== JSON.stringify(ruleColumns(row.rule)) ||
          dueTime !== row.template_due_time ||
          offsets.join() !== row.template_reminder_offsets.join();
        await client.query(
          `UPDATE app.recurrence_series
           SET template_title = $3, template_description = $4, template_priority = $5, template_due_time = $6,
             interval_weeks = $7, weekdays = $8, month_days = $9, missing_day_policy = $10,
             template_reminder_offsets = $12, schedule_revision = schedule_revision + $11,
             next_evaluation_at_utc = CASE WHEN $11 = 1 THEN last_generated_due_boundary_utc ELSE next_evaluation_at_utc END
           WHERE user_id = $1 AND id = $2`,
          [
            owner,
            id,
            template?.title ?? row.template_title,
            template?.description === undefined
              ? row.template_description
              : template.description,
            template?.priority ?? row.template_priority,
            dueTime,
            ...rule,
            revision ? 1 : 0,
            offsets,
          ],
        );
        if (input.template_subtasks)
          await replaceTemplateSubtasks(
            client,
            owner,
            row,
            input.template_subtasks,
          );
        const updated = await findSeries(client, owner, id);
        if (revision && row.last_generated_due_boundary_utc) {
          await cancelSeriesJobs(client, owner, id);
          await queueSeries(
            client,
            owner,
            updated,
            row.last_generated_due_boundary_utc,
          );
        }
        return readSeries(client, owner, updated);
      }),
    delete: (
      owner: string,
      id: string,
      ifMatch: string | null,
      requestId: string,
    ) =>
      write(owner, async (client) => {
        await lockSeries(client, owner, id, ifMatch);
        const { rows } = await client.query<{ task_id: string }>(
          `SELECT task_id FROM app.recurrence_slots WHERE user_id = $1 AND series_id = $2
             AND task_id IS NOT NULL AND scheduled_due_boundary_utc > statement_timestamp()`,
          [owner, id],
        );
        const taskIds: string[] = [];
        for (const { task_id } of rows) {
          const subtree = await findOwnedSubtree(client, owner, task_id);
          taskIds.push(...subtree.map((task) => task.id));
        }
        await lockOwnedResources(client, owner, { tasks: taskIds });
        await cancelSeriesJobs(client, owner, id);
        for (const taskId of taskIds)
          await cancelResourceWork(
            client,
            owner,
            { kind: "task", id: taskId },
            "delete",
          );
        await client.query(
          `DELETE FROM app.tasks WHERE user_id = $1 AND id = ANY($2::uuid[])`,
          [owner, rows.map(({ task_id }) => task_id)],
        );
        await client.query(
          `UPDATE app.recurrence_series SET cancelled_at = statement_timestamp(), next_evaluation_at_utc = NULL
           WHERE user_id = $1 AND id = $2`,
          [owner, id],
        );
        await auditResource(
          client,
          owner,
          { kind: "series", id },
          "SERIES_DELETED",
          requestId,
        );
      }),
  };
}
