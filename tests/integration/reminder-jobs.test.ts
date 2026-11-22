import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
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
import { taskCreateSchema } from "../../src/contracts/resources.ts";
import {
  claimAutomationJob,
  type Claim,
} from "../../src/server/automation/queue.ts";
import {
  dispatchAutomation,
  processAutomationClaim,
} from "../../src/server/automation/worker.ts";
import { prepareDeadlinePush } from "../../src/server/push/deadline.ts";
import { openSubscription } from "../../src/server/push/crypto.ts";
import type { Push } from "../../src/server/ports.ts";
import { generateOccurrences } from "../../src/server/recurrence/generation.ts";
import { createListService } from "../../src/server/services/lists.ts";
import {
  createPushSubscriptionService,
  rotatePushSubscriptions,
} from "../../src/server/services/push-subscriptions.ts";
import { createRecurrenceService } from "../../src/server/services/recurrence.ts";
import { cancelResourceWork } from "../../src/server/services/resource-deletion.ts";
import { createTaskService } from "../../src/server/services/tasks.ts";
import {
  addDueJob,
  type OwnerFixture,
} from "../support/automation-fixtures.ts";
import { createDisposableDatabase } from "../support/disposable-database.mjs";
import { seedOwners } from "../support/fixtures.ts";
import { pushFixture, subscriptionFixture } from "../support/push-fixtures.ts";

const etag = (value: { version: number }) => `"${value.version}"`;
const stopping = new AbortController().signal;

describe("M14 product reminder and device lifecycle", () => {
  let database: Awaited<ReturnType<typeof createDisposableDatabase>>;
  let db: Pool;
  let owner: OwnerFixture;
  let outsider: OwnerFixture;
  let tasks: ReturnType<typeof createTaskService>;
  const keys = pushFixture();

  beforeAll(async () => {
    database = await createDisposableDatabase(process.env);
    db = database.pool;
    tasks = createTaskService(db);
  });
  beforeEach(async () => {
    [owner, outsider] = await seedOwners(db);
  });
  afterEach(async () => {
    await db.query(
      "DELETE FROM app.notification_handoffs WHERE user_id = ANY($1)",
      [[owner.owner, outsider.owner]],
    );
    await db.query("DELETE FROM app.users WHERE id = ANY($1)", [
      [owner.owner, outsider.owner],
    ]);
  });
  afterAll(async () => {
    await database?.dispose();
  });

  function dueIn(minutes: number) {
    const instant = new Date(Date.now() + minutes * 60_000).toISOString();
    return {
      due_date: instant.slice(0, 10),
      due_time: instant.slice(11, 16),
      due_timezone: "UTC",
    };
  }

  async function jobs(taskId: string) {
    const { rows } = await db.query<{
      id: string;
      list_id: string;
      status: string;
      schedule_revision: number;
      due: Date;
      scheduled_for_utc: Date;
      offset_minutes: number;
      cancelled_at: Date | null;
    }>(
      `SELECT j.id, j.list_id, j.status, j.schedule_revision, t.due_at_utc AS due,
        j.scheduled_for_utc, r.offset_minutes, r.cancelled_at
       FROM app.notification_jobs j JOIN app.task_reminders r ON r.id = j.reminder_id
       JOIN app.tasks t ON t.id = j.task_id WHERE j.task_id = $1 ORDER BY j.schedule_revision, r.offset_minutes`,
      [taskId],
    );
    return rows;
  }

  function pushHandlers(send = vi.fn<Push["send"]>(async () => "accepted")) {
    return {
      send,
      handlers: { push: { prepare: prepareDeadlinePush, transport: { send } } },
    };
  }

  it("schedules three unique offsets, replaces a claimed revision, and clears work with the time", async () => {
    const task = await tasks.create(owner.owner, {
      title: "Deadline task",
      list_id: owner.list,
      ...dueIn(360),
      reminder_offsets_minutes: [120, 30, 60],
    });
    expect(task.reminder_offsets_minutes).toEqual([30, 60, 120]);
    const first = await jobs(task.id);
    expect(first.map((job) => job.offset_minutes)).toEqual([30, 60, 120]);
    expect(
      first.every(
        (job) =>
          job.status === "pending" &&
          job.due.getTime() - job.scheduled_for_utc.getTime() ===
            job.offset_minutes * 60_000,
      ),
    ).toBe(true);
    await db.query(
      "UPDATE app.users SET timezone = 'Asia/Ho_Chi_Minh' WHERE id = $1",
      [owner.owner],
    );
    expect(await jobs(task.id)).toEqual(first);
    const claim: Claim = {
      id: first[0].id,
      user_id: owner.owner,
      lease_token: randomUUID(),
    };
    await db.query(
      "UPDATE app.notification_jobs SET status = 'processing', lease_token = $2, lease_until = now() + interval '60 seconds' WHERE id = $1",
      [claim.id, claim.lease_token],
    );
    const moved = await tasks.edit(
      owner.owner,
      task.id,
      dueIn(420),
      etag(task),
      randomUUID(),
    );
    const replaced = await jobs(task.id);
    expect(replaced.filter((job) => job.status === "cancelled")).toHaveLength(
      3,
    );
    expect(
      replaced
        .filter((job) => job.status === "pending")
        .map((job) => job.schedule_revision),
    ).toEqual([2, 2, 2]);
    const { send, handlers } = pushHandlers();
    await processAutomationClaim(db, randomUUID(), handlers, claim);
    expect(send).not.toHaveBeenCalled();

    const cleared = await tasks.edit(
      owner.owner,
      task.id,
      { due_time: null },
      etag(moved),
      randomUUID(),
    );
    expect(cleared.reminder_offsets_minutes).toEqual([]);
    expect(
      (await jobs(task.id)).every(
        (job) => job.status === "cancelled" && job.cancelled_at,
      ),
    ).toBe(true);
    await expect(
      tasks.edit(
        owner.owner,
        task.id,
        { reminder_offsets_minutes: [30] },
        etag(cleared),
        randomUUID(),
      ),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(
      taskCreateSchema.safeParse({
        title: "Bad",
        reminder_offsets_minutes: [15, 15],
      }).success,
    ).toBe(false);
    expect(
      taskCreateSchema.safeParse({
        title: "Bad",
        reminder_offsets_minutes: [10],
      }).success,
    ).toBe(false);
  });

  it("skips past fire times, moves jobs with a subtree, and replans only the reopened item", async () => {
    const root = await tasks.create(owner.owner, {
      title: "Root",
      list_id: owner.list,
      ...dueIn(8),
      reminder_offsets_minutes: [0, 15, 30],
    });
    const child = await tasks.createSubtask(owner.owner, root.id, {
      title: "Child",
      ...dueIn(180),
      reminder_offsets_minutes: [15],
    });
    expect((await jobs(root.id)).map((job) => job.offset_minutes)).toEqual([0]);
    const current = await tasks.read(owner.owner, root.id);
    const moved = await tasks.edit(
      owner.owner,
      root.id,
      { list_id: owner.inbox },
      etag(current),
      randomUUID(),
    );
    expect((await jobs(child.id))[0].list_id).toBe(owner.inbox);
    const completed = await tasks.edit(
      owner.owner,
      root.id,
      { status: "completed" },
      etag(moved),
      randomUUID(),
    );
    expect((await jobs(root.id))[0].status).toBe("cancelled");
    expect((await jobs(child.id))[0].status).toBe("cancelled");
    await tasks.edit(
      owner.owner,
      root.id,
      { status: "todo" },
      etag(completed),
      randomUUID(),
    );
    expect((await jobs(root.id)).map((job) => job.status)).toEqual([
      "cancelled",
      "pending",
    ]);
    expect((await tasks.read(owner.owner, child.id)).status).toBe("completed");
    expect((await jobs(child.id)).map((job) => job.status)).toEqual([
      "cancelled",
    ]);
  });

  it("plugs encrypted owned subscriptions into per-device revocation and rotation", async () => {
    const service = createPushSubscriptionService(
      db,
      undefined,
      () => keys.config,
    );
    const input = subscriptionFixture();
    const item = await service.subscribe(owner.owner, input);
    expect(await service.subscribe(owner.owner, input)).toEqual(item);
    expect(await service.list(outsider.owner)).toMatchObject({ items: [] });
    await expect(
      service.subscribe(outsider.owner, input),
    ).rejects.toMatchObject({ code: "PUSH_SUBSCRIPTION_CONFLICT" });
    await expect(service.revoke(outsider.owner, item.id)).rejects.toMatchObject(
      { code: "NOT_FOUND" },
    );
    await expect(
      service.subscribe(owner.owner, {
        ...input,
        endpoint: "https://localhost/push",
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(await rotatePushSubscriptions(db, keys.nextConfig)).toBe(1);
    expect(await rotatePushSubscriptions(db, keys.nextConfig)).toBe(0);
    const {
      rows: [stored],
    } = await db.query(
      "SELECT endpoint_hash,encrypted_subscription,encryption_key_version FROM app.push_subscriptions WHERE id = $1",
      [item.id],
    );
    expect(stored.endpoint_hash).toMatch(/^[a-f0-9]{64}$/);
    expect(stored.encryption_key_version).toBe(2);
    expect(
      openSubscription(
        keys.nextConfig,
        item.id,
        2,
        stored.encrypted_subscription,
      ),
    ).toEqual(input);
    await service.revoke(owner.owner, item.id);
    expect((await service.list(owner.owner)).items).toEqual([]);
    expect(
      (
        await db.query(
          "SELECT encrypted_subscription FROM app.push_subscriptions WHERE id = $1",
          [item.id],
        )
      ).rows[0],
    ).toEqual({ encrypted_subscription: null });
  });

  it("sends localized minimal content and settles accepted, revoked, rejected, retryable and unknown devices", async () => {
    await db.query("UPDATE app.users SET locale='vi' WHERE id=$1", [
      owner.owner,
    ]);
    await db.query(
      "UPDATE app.tasks SET title='Bản báo cáo', description='Hidden description' WHERE id=$1",
      [owner.grandchild],
    );
    const job = await addDueJob(db, owner);
    const subscriptions = createPushSubscriptionService(
      db,
      undefined,
      () => keys.config,
    );
    const devices = [];
    for (let i = 0; i < 5; i++)
      devices.push(
        await subscriptions.subscribe(owner.owner, subscriptionFixture()),
      );
    await subscriptions.subscribe(outsider.owner, subscriptionFixture());
    const results = new Map(
      devices.map(({ id }, index) => [
        id,
        (["accepted", "revoked", "rejected", "retryable", "unknown"] as const)[
          index
        ],
      ]),
    );
    const send = vi.fn<Push["send"]>(async ({ subscriptionId }) =>
      results.get(subscriptionId)!,
    );
    const { handlers } = pushHandlers(send);
    expect(await dispatchAutomation(db, randomUUID(), handlers, stopping)).toBe(
      5,
    );
    expect(send).toHaveBeenCalledTimes(5);
    for (const [message] of send.mock.calls) {
      expect(message.notification).toMatchObject({
        title: "Nhắc công việc",
        body: expect.stringContaining("Bản báo cáo"),
        path: `/app/tasks/${owner.grandchild}`,
      });
      expect(JSON.stringify(message.notification)).not.toContain(
        "Hidden description",
      );
    }
    const { rows } = await db.query(
      "SELECT subscription_id,state,attempts FROM app.notification_deliveries WHERE job_id=$1",
      [job.id],
    );
    expect(rows).toEqual(
      expect.arrayContaining(
        devices.map(({ id }, index) => ({
          subscription_id: id,
          attempts: 1,
          state: ["accepted", "failed", "failed", "pending", "unknown"][index],
        })),
      ),
    );

    // Move the fixture through its due instant while preserving a matching revision and fire time.
    await db.query(
      "UPDATE app.tasks SET due_at_utc = date_trunc('minute', statement_timestamp()) - interval '1 minute' WHERE id = $1",
      [owner.grandchild],
    );
    await db.query(
      `UPDATE app.tasks t SET schedule_revision = j.schedule_revision
       FROM app.notification_jobs j WHERE j.id = $1 AND t.id = j.task_id`,
      [job.id],
    );
    await db.query(
      `UPDATE app.task_reminders r SET fire_at_utc = t.due_at_utc - r.offset_minutes * interval '1 minute'
       FROM app.tasks t WHERE r.id = $1 AND r.task_id = t.id`,
      [job.reminder],
    );
    await db.query(
      `UPDATE app.notification_jobs j SET next_attempt_at = statement_timestamp(), scheduled_for_utc = r.fire_at_utc
       FROM app.task_reminders r WHERE j.id = $1 AND j.reminder_id = r.id`,
      [job.id],
    );
    await dispatchAutomation(db, randomUUID(), handlers, stopping);
    expect(send).toHaveBeenCalledTimes(5);
    expect((await jobs(owner.grandchild))[0].status).toBe("cancelled");
  });

  it("cancels claim-before-completion and claim-before-list-deletion with the real due prepare handler", async () => {
    await createPushSubscriptionService(
      db,
      undefined,
      () => keys.config,
    ).subscribe(owner.owner, subscriptionFixture());
    const { handlers, send } = pushHandlers();
    await addDueJob(db, owner);
    const completionClaim = (await claimAutomationJob(db, ["due"]))!;
    const root = await tasks.read(owner.owner, owner.parent);
    await tasks.edit(
      owner.owner,
      root.id,
      { status: "completed" },
      etag(root),
      randomUUID(),
    );
    await processAutomationClaim(db, randomUUID(), handlers, completionClaim);
    const target = await tasks.create(owner.owner, {
      list_id: owner.list,
      title: "Delete before handoff",
    });
    const doomed = await addDueJob(db, owner, target.id);
    const deletionClaim = (await claimAutomationJob(db, ["due"]))!;
    const list = await createListService(db).read(owner.owner, owner.list);
    await createListService(db).delete(
      owner.owner,
      owner.list,
      etag(list),
      randomUUID(),
    );
    await processAutomationClaim(db, randomUUID(), handlers, deletionClaim);
    expect(send).not.toHaveBeenCalled();
    expect(
      (
        await db.query("SELECT id FROM app.notification_jobs WHERE id = $1", [
          doomed.id,
        ])
      ).rows,
    ).toEqual([]);
  });

  it("clones template offsets into occurrences while scheduling work only for the next live occurrence", async () => {
    const {
      rows: [{ start }],
    } = await db.query<{ start: string }>(
      "SELECT (date_trunc('week', current_date)::date - 14)::text AS start",
    );
    const recurrence = createRecurrenceService(db);
    const created = await recurrence.create(owner.owner, {
      list_id: owner.list,
      timezone: "UTC",
      start_date: start,
      template: {
        title: "Weekly report",
        due_time: "12:00",
        reminder_offsets_minutes: [0],
      },
      rule: { frequency: "weekly", interval_weeks: 1, weekdays: [1] },
    });
    expect(created.first_instance.reminder_offsets_minutes).toEqual([0]);
    expect(await jobs(created.first_instance.id)).toHaveLength(0);
    await dispatchAutomation(
      db,
      randomUUID(),
      { generate: generateOccurrences },
      stopping,
    );
    const {
      rows: [count],
    } = await db.query(
      `SELECT count(*)::int AS jobs, bool_and(j.scheduled_for_utc > statement_timestamp()) AS all_future
       FROM app.notification_jobs j JOIN app.tasks t ON t.id = j.task_id WHERE t.series_id = $1`,
      [created.series.id],
    );
    expect(count).toEqual({ jobs: 1, all_future: true });
  });

  it("allows an accepted handoff to finish and blocks the next device after completion commits", async () => {
    const subscriptions = createPushSubscriptionService(
      db,
      undefined,
      () => keys.config,
    );
    await subscriptions.subscribe(owner.owner, subscriptionFixture());
    await subscriptions.subscribe(owner.owner, subscriptionFixture());
    await addDueJob(db, owner);
    const task = await tasks.read(owner.owner, owner.grandchild);
    const entered = Promise.withResolvers<void>();
    const accepted = Promise.withResolvers<"accepted">();
    const send = vi.fn<Push["send"]>(() => {
      entered.resolve();
      return accepted.promise;
    });
    const { handlers } = pushHandlers(send);
    const claim = (await claimAutomationJob(db, ["due"]))!;
    const running = processAutomationClaim(db, randomUUID(), handlers, claim);
    await entered.promise;
    const completing = tasks.edit(
      owner.owner,
      task.id,
      { status: "completed" },
      etag(task),
      randomUUID(),
    );
    try {
      let waiting = false;
      for (let attempt = 0; !waiting && attempt < 100; attempt++) {
        const {
          rows: [lock],
        } = await db.query<{ waiting: boolean }>(
          "SELECT EXISTS (SELECT FROM pg_locks WHERE locktype = 'advisory' AND NOT granted) AS waiting",
        );
        waiting = lock.waiting;
      }
      expect(waiting).toBe(true);
    } finally {
      accepted.resolve("accepted");
      await Promise.all([running, completing]);
    }
    await dispatchAutomation(db, randomUUID(), handlers, stopping);
    expect(send).toHaveBeenCalledOnce();
    const { rows } = await db.query(
      "SELECT state FROM app.notification_deliveries WHERE job_id = $1 ORDER BY state",
      [claim.id],
    );
    expect(rows).toEqual([{ state: "accepted" }, { state: "cancelled" }]);
  });

  it("rolls back both descendant completion and real reminder cancellation on failure", async () => {
    const root = await tasks.create(owner.owner, {
      list_id: owner.list,
      title: "Rollback root",
      ...dueIn(120),
      reminder_offsets_minutes: [0],
    });
    const child = await tasks.createSubtask(owner.owner, root.id, {
      title: "Rollback child",
      ...dueIn(120),
      reminder_offsets_minutes: [30],
    });
    const before = await Promise.all([jobs(root.id), jobs(child.id)]);
    const cancel = vi.fn<typeof cancelResourceWork>(async (...args) => {
      await cancelResourceWork(...args);
      if (cancel.mock.calls.length === 2)
        throw new Error("Fixture cancellation failure");
    });
    const failing = createTaskService(db, undefined, cancel);
    const current = await tasks.read(owner.owner, root.id);
    await expect(
      failing.edit(
        owner.owner,
        root.id,
        { status: "completed" },
        etag(current),
        randomUUID(),
      ),
    ).rejects.toThrow("Fixture cancellation failure");
    expect(await tasks.read(owner.owner, root.id)).toEqual(current);
    expect(await tasks.read(owner.owner, child.id)).toEqual(child);
    expect(await Promise.all([jobs(root.id), jobs(child.id)])).toEqual(before);
  });
});
