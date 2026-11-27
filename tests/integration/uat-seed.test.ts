import { afterEach, describe, expect, it } from "vitest";
import { createDisposableDatabase } from "../support/disposable-database.mjs";
import { seedUatFixtures } from "../../scripts/seed-uat.ts";
import { createTaskService } from "../../src/server/services/tasks.ts";

let disposable:
  Awaited<ReturnType<typeof createDisposableDatabase>> | undefined;

afterEach(async () => {
  await disposable?.dispose();
  disposable = undefined;
});

describe("M18 UAT fixture seeder", () => {
  it.each([
    ["2026-11-27T16:59:59.999Z", "2026-11-27", "2026-11-26"],
    ["2026-11-27T17:00:00.000Z", "2026-11-28", "2026-11-27"],
  ])(
    "seeds local today and yesterday at %s",
    async (instant, today, yesterday) => {
      disposable = await createDisposableDatabase(process.env);
      const { ownerA } = await seedUatFixtures(disposable.pool, {
        mailKey: Buffer.alloc(32, 9),
        ownerAPassword: "TempUatPasswordA1!",
        ownerBPassword: "TempUatPasswordB1!",
        now: new Date(instant),
      });
      const tasks = createTaskService(disposable.pool);
      const { items } = await tasks.collection(ownerA.userId, {
        list_id: ownerA.workListId,
        limit: 50,
      });

      expect(items).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            title: "UAT Today date-only task",
            due_date: today,
            due_time: null,
          }),
          expect.objectContaining({
            title: "UAT Overdue task",
            due_date: yesterday,
            due_time: null,
          }),
        ]),
      );
    },
  );

  it("seeds two isolated owners with core UAT fixtures and is idempotent on repeat runs", async () => {
    disposable = await createDisposableDatabase(process.env);
    const mailKey = Buffer.alloc(32, 9);

    const first = await seedUatFixtures(disposable.pool, {
      mailKey,
      ownerAPassword: "TempUatPasswordA1!",
      ownerBPassword: "TempUatPasswordB1!",
    });
    expect(first.ownerA.created).toBe(true);
    expect(first.ownerB.created).toBe(true);
    expect(first.ownerA.parentTaskId).toMatch(/^[0-9a-f-]{36}$/);
    expect(first.ownerB.privateTaskId).toMatch(/^[0-9a-f-]{36}$/);

    const {
      rows: [counts],
    } = await disposable.pool.query<{
      tasks_a: number;
      series_a: number;
      tasks_b: number;
    }>(
      `SELECT
        (SELECT count(*)::int FROM app.tasks WHERE user_id = $1) AS tasks_a,
        (SELECT count(*)::int FROM app.recurrence_series WHERE user_id = $1) AS series_a,
        (SELECT count(*)::int FROM app.tasks WHERE user_id = $2) AS tasks_b`,
      [first.ownerA.userId, first.ownerB.userId],
    );
    expect(counts.tasks_a).toBeGreaterThanOrEqual(10);
    expect(counts.series_a).toBe(2);
    expect(counts.tasks_b).toBe(1);

    const second = await seedUatFixtures(disposable.pool, {
      mailKey,
      ownerAPassword: "TempUatPasswordA1!",
      ownerBPassword: "TempUatPasswordB1!",
    });
    expect(second.ownerA.created).toBe(false);
    expect(second.ownerB.created).toBe(false);
    expect(second.ownerB.privateTaskId).toBe(first.ownerB.privateTaskId);
  });
});
