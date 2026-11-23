import { randomUUID } from "node:crypto";
import pg, { type Pool } from "pg";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { recurrenceCreateSchema } from "../../src/contracts/recurrence.ts";
import { previewRecurrenceDates } from "../../src/recurrence/calendar.ts";
import type { MonthlyRule } from "../../src/recurrence/monthly.ts";
import {
  claimAutomationJob,
  type Claim,
} from "../../src/server/automation/queue.ts";
import {
  dispatchAutomation,
  processAutomationClaim,
} from "../../src/server/automation/worker.ts";
import { generateOccurrences } from "../../src/server/recurrence/generation.ts";
import { createListService } from "../../src/server/services/lists.ts";
import { createRecurrenceService } from "../../src/server/services/recurrence.ts";
import { createTaskService } from "../../src/server/services/tasks.ts";
import { createDisposableDatabase } from "../support/disposable-database.mjs";
import { seedOwners } from "../support/fixtures.ts";

const handlers = { generate: generateOccurrences };
const stopping = new AbortController().signal;
const etag = (version: number) => `"${version}"`;
type Fixture = Awaited<ReturnType<typeof seedOwners>>[number];

describe("recurring series product flow on PostgreSQL", () => {
  let database: Awaited<ReturnType<typeof createDisposableDatabase>>;
  let db: Pool;
  let owner: Fixture;
  let outsider: Fixture;
  let series: ReturnType<typeof createRecurrenceService>;
  let tasks: ReturnType<typeof createTaskService>;

  beforeAll(async () => {
    database = await createDisposableDatabase(process.env);
    db = database.pool;
    series = createRecurrenceService(db);
    tasks = createTaskService(db);
  });
  beforeEach(async () => {
    [owner, outsider] = await seedOwners(db);
  });
  afterEach(async () => {
    await db.query("DELETE FROM app.users WHERE id = ANY($1)", [
      [owner.owner, outsider.owner],
    ]);
  });
  afterAll(async () => {
    await database?.dispose();
  });

  function create(
    start = "2024-01-01",
    interval = 1,
    weekdays = [1, 3, 5],
    dueTime?: string,
  ) {
    return series.create(
      owner.owner,
      recurrenceCreateSchema.parse({
        list_id: owner.list,
        template: { title: "Weekly checklist", due_time: dueTime },
        template_subtasks: [
          { title: "Read notes" },
          { title: "Draft response", parent_index: 0 },
        ],
        start_date: start,
        timezone: "America/New_York",
        rule: { frequency: "weekly", interval_weeks: interval, weekdays },
      }),
    );
  }

  function createMonthly(start: string, rule: MonthlyRule) {
    return series.create(
      owner.owner,
      recurrenceCreateSchema.parse({
        list_id: owner.list,
        template: { title: "Monthly checklist" },
        template_subtasks: [{ title: "Read notes" }],
        start_date: start,
        timezone: "UTC",
        rule,
      }),
    );
  }

  async function ledger(id: string) {
    return (
      await db.query<{
        date: string;
        task_id: string | null;
        deleted_at: Date | null;
        schedule_revision: number;
        future: boolean;
        boundary: Date;
      }>(
        `SELECT scheduled_local_date::text AS date, task_id, deleted_at, schedule_revision,
        scheduled_due_boundary_utc AS boundary, scheduled_due_boundary_utc > statement_timestamp() AS future
       FROM app.recurrence_slots WHERE series_id = $1 ORDER BY scheduled_local_date`,
        [id],
      )
    ).rows;
  }

  async function claim(): Promise<Claim> {
    const job = await claimAutomationJob(db, ["recurrence"]);
    expect(job).toBeDefined();
    return job!;
  }

  const run = (job: Claim) =>
    processAutomationClaim(db, randomUUID(), handlers, job);
  const drain = () => dispatchAutomation(db, randomUUID(), handlers, stopping);

  it("rolls back the series, slot and root when first-instance cloning fails", async () => {
    const migration = new pg.Client({
      connectionString: database.migrationUrl,
    });
    await migration.connect();
    try {
      await migration.query(`CREATE FUNCTION app.reject_fixture_subtask() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF NEW.title = 'Draft response' THEN RAISE EXCEPTION 'Fixture failed while cloning'; END IF;
          RETURN NEW;
        END $$;
        CREATE TRIGGER reject_fixture_subtask BEFORE INSERT ON app.tasks
        FOR EACH ROW EXECUTE FUNCTION app.reject_fixture_subtask()`);
      await expect(create()).rejects.toThrow("Fixture failed while cloning");
      const {
        rows: [counts],
      } = await db.query(
        `SELECT
          (SELECT count(*)::int FROM app.recurrence_series WHERE user_id = $1) AS series,
          (SELECT count(*)::int FROM app.recurrence_slots WHERE user_id = $1) AS slots,
          (SELECT count(*)::int FROM app.tasks WHERE user_id = $1 AND series_id IS NOT NULL) AS occurrences,
          (SELECT count(*)::int FROM app.notification_jobs WHERE user_id = $1) AS jobs`,
        [owner.owner],
      );
      expect(counts).toEqual({ series: 0, slots: 0, occurrences: 0, jobs: 0 });
    } finally {
      try {
        await migration.query(
          "DROP TRIGGER IF EXISTS reject_fixture_subtask ON app.tasks; DROP FUNCTION IF EXISTS app.reject_fixture_subtask()",
        );
      } finally {
        await migration.end();
      }
    }
  });

  it("waits for the original boundary despite edits and completion, then clones an independent hierarchy", async () => {
    const future = await create("2099-01-05");
    const current = await tasks.details(owner.owner, future.first_instance.id);
    expect(current.recurrence).toMatchObject({
      series_id: future.series.id,
      timezone: "America/New_York",
    });
    const changed = await tasks.edit(
      owner.owner,
      current.task.id,
      {
        due_date: "2020-01-01",
        due_time: "08:00",
        status: "completed",
      },
      etag(current.task.version),
      randomUUID(),
    );
    expect(changed.due_timezone).toBe("America/New_York");
    expect(await drain()).toBe(0);
    expect(await ledger(future.series.id)).toHaveLength(1);

    const past = await create("2026-01-05", 3);
    const first = await tasks.details(owner.owner, past.first_instance.id);
    const originalChild = first.subtasks.items[0];
    await tasks.edit(
      owner.owner,
      originalChild.id,
      { title: "Only this child" },
      etag(originalChild.version),
      randomUUID(),
    );
    await run(await claim());
    const dates = await ledger(past.series.id);
    expect(dates.slice(0, 5).map((slot) => slot.date)).toEqual(
      previewRecurrenceDates(past.series.start_date, past.series.rule),
    );
    expect((await tasks.read(owner.owner, first.task.id)).status).toBe("todo");
    const second = await tasks.details(owner.owner, dates[1].task_id!);
    expect(second.task.status).toBe("todo");
    const secondChild = second.subtasks.items[0];
    expect(secondChild).toMatchObject({ title: "Read notes", status: "todo" });
    expect(secondChild.id).not.toBe(originalChild.id);
    const nested = await tasks.details(owner.owner, secondChild.id);
    expect(nested.subtasks.items[0]).toMatchObject({
      title: "Draft response",
      parent_task_id: secondChild.id,
    });
  });

  it("rolls back a failed batch and recovers over 100 slots with competing workers", async () => {
    const {
      rows: [{ start }],
    } = await db.query<{ start: string }>(
      "SELECT (date_trunc('week', current_date)::date - 108 * 7)::text AS start",
    );
    const created = await create(start, 1, [1]);
    const job = await claim();
    expect(await claimAutomationJob(db, ["recurrence"])).toBeUndefined();
    await processAutomationClaim(
      db,
      randomUUID(),
      {
        generate: async (client, input) => {
          await generateOccurrences(client, input);
          throw new Error("Fixture failure after writes and before commit");
        },
      },
      job,
    );
    expect(await ledger(created.series.id)).toHaveLength(1);
    const {
      rows: [{ ready_at }],
    } = await db.query<{ ready_at: Date }>(
      "UPDATE app.notification_jobs SET next_attempt_at = statement_timestamp() WHERE id = $1 RETURNING next_attempt_at AS ready_at",
      [job.id],
    );
    const retry = await claim();
    await run(job);
    expect(await ledger(created.series.id)).toHaveLength(1);
    const retryStarted = performance.now();
    const lag = Date.now() - ready_at.getTime();
    await run(retry);
    const batchElapsed = performance.now() - retryStarted;
    const recovered = (await ledger(created.series.id)).length - 1;
    if (process.env.TASK_APP_PROFILE === "1")
      console.log(
        JSON.stringify({
          recurrence_slots: recovered,
          queue_retry_lag_ms: lag,
          owner_batch_ms_including_lock_and_commit: Number(
            batchElapsed.toFixed(2),
          ),
        }),
      );
    expect(recovered).toBeGreaterThan(0);
    expect(recovered).toBeLessThanOrEqual(100);
    await vi.waitFor(
      async () => {
        await Promise.all([drain(), drain()]);
        expect((await ledger(created.series.id)).at(-1)?.future).toBe(true);
      },
      { timeout: 35_000 },
    );
    const slots = await ledger(created.series.id);
    expect(slots.length).toBeGreaterThan(101);
    expect(slots.filter(({ future }) => future)).toEqual([slots.at(-1)]);
    expect(new Set(slots.map(({ task_id }) => task_id)).size).toBe(
      slots.length,
    );
    expect(await drain()).toBe(0);
    expect(await ledger(created.series.id)).toEqual(slots);
    const {
      rows: [counts],
    } = await db.query(
      `SELECT (SELECT count(*)::int FROM app.task_reminders WHERE user_id = $1) AS reminders,
        (SELECT count(*)::int FROM app.notification_jobs WHERE user_id = $1 AND kind <> 'recurrence') AS notifications`,
      [owner.owner],
    );
    expect(counts).toEqual({ reminders: 0, notifications: 0 });
  }, 40_000);

  it("retains deleted dates and revises only ungenerated slots, including when an old claim exists", async () => {
    const created = await create("2024-01-01", 2);
    await expect(
      series.read(outsider.owner, created.series.id),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      tasks.edit(
        owner.owner,
        created.first_instance.id,
        { list_id: owner.inbox },
        etag(created.first_instance.version),
        randomUUID(),
      ),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await tasks.delete(
      owner.owner,
      created.first_instance.id,
      etag(created.first_instance.version),
      randomUUID(),
    );
    const firstClaim = await claim();
    const retitled = await series.patch(
      owner.owner,
      created.series.id,
      { template: { title: "Renamed template" } },
      etag(created.series.version),
    );
    expect(retitled.schedule_revision).toBe(1);
    const revised = await series.patch(
      owner.owner,
      created.series.id,
      {
        rule: { frequency: "weekly", interval_weeks: 3, weekdays: [3] },
        template: { due_time: "11:00" },
        template_subtasks: [{ title: "Replacement" }],
      },
      etag(retitled.version),
    );
    expect(revised).toMatchObject({
      start_date: "2024-01-01",
      schedule_revision: 2,
    });
    await expect(
      series.patch(
        owner.owner,
        revised.id,
        { template: { title: "Stale edit" } },
        etag(retitled.version),
      ),
    ).rejects.toMatchObject({ code: "VERSION_CONFLICT" });
    await run(firstClaim);
    expect(await ledger(created.series.id)).toHaveLength(1);
    await drain();
    const [first, next] = await ledger(revised.id);
    expect(first).toMatchObject({
      date: "2024-01-01",
      task_id: null,
      schedule_revision: 1,
      deleted_at: expect.any(Date),
    });
    expect(first.boundary.toISOString()).toBe("2024-01-02T05:00:00.000Z");
    expect(next).toMatchObject({ date: "2024-01-03", schedule_revision: 2 });
    expect(next.boundary.toISOString()).toBe("2024-01-03T16:00:00.000Z");
    const second = await tasks.details(owner.owner, next.task_id!);
    expect(second.task.title).toBe("Renamed template");
    expect(second.subtasks.items.map(({ title }) => title)).toEqual([
      "Replacement",
    ]);
  });

  it.each(["series", "list"] as const)(
    "handles %s deletion before and after generation",
    async (resource) => {
      const after = await create("2025-01-06", 3, [1]);
      await drain();
      const slots = await ledger(after.series.id);
      const future = slots.at(-1)!;
      expect(future.future).toBe(true);
      const edited = await tasks.read(owner.owner, future.task_id!);
      await tasks.edit(
        owner.owner,
        edited.id,
        { due_date: "2020-01-01" },
        etag(edited.version),
        randomUUID(),
      );
      const before = await create("2024-01-01", 3, [1]);
      const pending = await claim();
      if (resource === "series") {
        for (const { series: item } of [before, after]) {
          const fresh = await series.read(owner.owner, item.id);
          await series.delete(
            owner.owner,
            item.id,
            etag(fresh.version),
            randomUUID(),
          );
        }
        await run(pending);
        expect(await ledger(before.series.id)).toHaveLength(1);
        expect(
          (await tasks.details(owner.owner, before.first_instance.id))
            .recurrence?.active,
        ).toBe(false);
        const afterDelete = await ledger(after.series.id);
        expect(afterDelete).toHaveLength(slots.length);
        expect(afterDelete.at(-1)).toMatchObject({
          task_id: null,
          deleted_at: expect.any(Date),
        });
        expect(afterDelete.slice(0, -1)).toEqual(slots.slice(0, -1));
      } else {
        const lists = createListService(db);
        const list = await lists.read(owner.owner, owner.list);
        await lists.delete(
          owner.owner,
          list.id,
          etag(list.version),
          randomUUID(),
        );
        await run(pending);
        expect(await ledger(before.series.id)).toHaveLength(0);
        expect(await ledger(after.series.id)).toHaveLength(0);
      }
      await expect(
        tasks.read(owner.owner, future.task_id!),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      expect(await drain()).toBe(0);
    },
  );

  it("reserves exactly one February 2027 slot and enforces monthly start matching in PostgreSQL", async () => {
    const rule: MonthlyRule = {
      frequency: "monthly",
      month_days: [31, 30, 29],
      missing_day_policy: "use_last_day",
    };
    await expect(
      db.query(
        `INSERT INTO app.recurrence_series
        (id, user_id, list_id, template_title, timezone, frequency, month_days, missing_day_policy, start_date)
       VALUES ($1, $2, $3, 'Invalid monthly start', 'UTC', 'monthly', ARRAY[31], 'skip_month', '2027-02-28')`,
        [randomUUID(), owner.owner, owner.list],
      ),
    ).rejects.toMatchObject({
      code: "23514",
      message: "monthly start must match an effective selected date",
    });
    const created = await createMonthly("2027-02-28", rule);
    expect(created.first_instance.due_date).toBe("2027-02-28");
    expect(created.series.rule).toEqual({ ...rule, month_days: [29, 30, 31] });
    expect(
      (await ledger(created.series.id)).map(({ date, task_id }) => ({
        date,
        task_id,
      })),
    ).toEqual([{ date: "2027-02-28", task_id: created.first_instance.id }]);
    expect(
      previewRecurrenceDates(created.series.start_date, created.series.rule),
    ).toEqual([
      "2027-02-28",
      "2027-03-29",
      "2027-03-30",
      "2027-03-31",
      "2027-04-29",
    ]);
  });

  it("matches the monthly preview during catch-up and deduplicates leap, non-leap, and 30-day months", async () => {
    const created = await createMonthly("2024-01-31", {
      frequency: "monthly",
      month_days: [29, 30, 31],
      missing_day_policy: "use_last_day",
    });
    const claimed = await claim();
    const entered = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    const running = processAutomationClaim(
      db,
      randomUUID(),
      {
        generate: async (client, input) => {
          entered.resolve();
          await resume.promise;
          return generateOccurrences(client, input);
        },
      },
      claimed,
    );
    try {
      expect(
        await Promise.race([
          entered.promise.then(() => true),
          running.then(() => false),
        ]),
      ).toBe(true);
      await run(claimed);
    } finally {
      resume.resolve();
      await running;
    }
    await drain();
    const slots = await ledger(created.series.id);
    const dates = slots.map(({ date }) => date);
    expect(dates.slice(0, 5)).toEqual(
      previewRecurrenceDates(created.series.start_date, created.series.rule),
    );
    expect(dates.filter((date) => date.startsWith("2024-02"))).toEqual([
      "2024-02-29",
    ]);
    expect(dates.filter((date) => date.startsWith("2024-04"))).toEqual([
      "2024-04-29",
      "2024-04-30",
    ]);
    expect(dates.filter((date) => date.startsWith("2025-02"))).toEqual([
      "2025-02-28",
    ]);
    expect(slots.filter(({ future }) => future)).toEqual([slots.at(-1)]);
    const leap = slots.find(({ date }) => date === "2024-02-29")!;
    const details = await tasks.details(owner.owner, leap.task_id!);
    expect(details.subtasks.items[0]).toMatchObject({
      title: "Read notes",
      status: "todo",
    });
    await tasks.delete(
      owner.owner,
      details.task.id,
      etag(details.task.version),
      randomUUID(),
    );
    await run(claimed);
    expect(
      (await ledger(created.series.id)).filter(
        ({ date }) => date === leap.date,
      ),
    ).toEqual([
      expect.objectContaining({
        date: leap.date,
        task_id: null,
        deleted_at: expect.any(Date),
      }),
    ]);
  });

  it("applies a revised skip policy after the last reserved date and discards an older claim", async () => {
    const created = await createMonthly("2025-01-31", {
      frequency: "monthly",
      month_days: [31],
      missing_day_policy: "use_last_day",
    });
    await tasks.delete(
      owner.owner,
      created.first_instance.id,
      etag(created.first_instance.version),
      randomUUID(),
    );
    const stale = await claim();
    await expect(
      series.patch(
        owner.owner,
        created.series.id,
        {
          rule: { frequency: "weekly", interval_weeks: 1, weekdays: [5] },
        },
        etag(created.series.version),
      ),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    const revised = await series.patch(
      owner.owner,
      created.series.id,
      {
        rule: {
          frequency: "monthly",
          month_days: [31],
          missing_day_policy: "skip_month",
        },
      },
      etag(created.series.version),
    );
    expect(revised.schedule_revision).toBe(2);
    await run(stale);
    expect(await ledger(revised.id)).toHaveLength(1);
    await drain();
    const slots = await ledger(revised.id);
    expect(slots.slice(0, 5).map(({ date }) => date)).toEqual([
      "2025-01-31",
      "2025-03-31",
      "2025-05-31",
      "2025-07-31",
      "2025-08-31",
    ]);
    expect(slots[0]).toMatchObject({
      task_id: null,
      schedule_revision: 1,
      deleted_at: expect.any(Date),
    });
    expect(slots.slice(1).every((slot) => slot.schedule_revision === 2)).toBe(
      true,
    );
  });
});
