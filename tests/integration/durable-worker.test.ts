import { fork } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import pg, { type Pool, type PoolClient, type QueryResult } from "pg";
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
import { resolveStoppedWorkerHandoff } from "../../src/server/automation/delivery.ts";
import {
  claimAutomationJob,
  type Claim,
  type JobKind,
} from "../../src/server/automation/queue.ts";
import {
  dispatchAutomation,
  processAutomationClaim,
  type AutomationHandlers,
} from "../../src/server/automation/worker.ts";
import {
  ownerLockKey,
  withOwnerTransaction,
} from "../../src/server/db/transaction.ts";
import type { Push, PushOutcome } from "../../src/server/ports.ts";
import { createListService } from "../../src/server/services/lists.ts";
import { cancelResourceWork } from "../../src/server/services/resource-deletion.ts";
import { createTaskService } from "../../src/server/services/tasks.ts";
import { runWorker } from "../../workers/loop.ts";
import {
  addDueJob,
  addSeriesJob,
  addSubscription,
  createFixtureOccurrence,
  type OwnerFixture,
} from "../support/automation-fixtures.ts";
import { createDisposableDatabase } from "../support/disposable-database.mjs";
import { seedOwners } from "../support/fixtures.ts";

const stopped = new AbortController().signal;
const pushHandler = (transport: Push): AutomationHandlers => ({
  push: {
    transport,
    prepare: async () => ({ messageKey: "fixture", parameters: {} }),
  },
});

describe("M11 durable worker on PostgreSQL", () => {
  let database: Awaited<ReturnType<typeof createDisposableDatabase>>;
  let db: Pool;
  let a: OwnerFixture;
  let b: OwnerFixture;
  let worker: string;

  beforeAll(async () => {
    database = await createDisposableDatabase(process.env);
    db = database.pool;
  });
  beforeEach(async () => {
    [a, b] = await seedOwners(db);
    worker = randomUUID();
  });
  afterEach(async () => {
    const owners = [[a.owner, b.owner]];
    await db.query(
      "DELETE FROM app.notification_handoffs WHERE user_id = ANY($1)",
      owners,
    );
    await db.query("DELETE FROM app.users WHERE id = ANY($1)", owners);
  });
  afterAll(async () => {
    await database?.dispose();
  });

  async function claim(kind: JobKind, id: string) {
    const result = await claimAutomationJob(db, [kind]);
    expect(result?.id).toBe(id);
    return result!;
  }
  async function expireLease(id: string) {
    await db.query(
      "UPDATE app.notification_jobs SET lease_until = statement_timestamp() - interval '1 second' WHERE id = $1",
      [id],
    );
  }
  async function status(id: string) {
    const {
      rows: [job],
    } = await db.query(
      "SELECT status,lease_token,attempts FROM app.notification_jobs WHERE id = $1",
      [id],
    );
    return job;
  }
  async function deleteList(fixture = a, pool = db) {
    const service = createListService(pool);
    const list = await service.read(fixture.owner, fixture.list);
    return service.delete(
      fixture.owner,
      fixture.list,
      `"${list.version}"`,
      randomUUID(),
    );
  }
  async function waitForOwnerWaiter() {
    for (let attempt = 0; attempt < 500; attempt++) {
      const {
        rows: [lock],
      } = await db.query(
        "SELECT EXISTS (SELECT FROM pg_locks WHERE locktype = 'advisory' AND NOT granted) AS waiting",
      );
      if (lock.waiting) return;
    }
    throw new Error("Expected a competing owner advisory lock request");
  }
  async function crashWorker(
    crashAt: "before-commit" | "after-commit" | "after-acceptance",
    claimed: Claim,
  ) {
    const child = fork(
      fileURLToPath(
        new URL("../support/automation-child.mjs", import.meta.url),
      ),
      [],
      {
        execArgv: ["--conditions=react-server"],
        env: { ...process.env, AUTOMATION_TEST_URL: database.runtimeUrl },
        stdio: ["ignore", "ignore", "inherit", "ipc"],
      },
    );
    const exit = once(child, "exit");
    try {
      const checkpoint = Promise.race([
        once(child, "message").then(
          ([message]) => message as { task?: string },
        ),
        exit.then(() => {
          throw new Error("Worker exited before its checkpoint");
        }),
      ]);
      child.send({ claim: claimed, workerId: worker, crashAt });
      return await checkpoint;
    } finally {
      child.kill("SIGKILL");
      await exit;
    }
  }

  it("enforces recurrence, ownership, subscription and logical identity constraints", async () => {
    const { series, id } = await addSeriesJob(db, a);
    await expect(
      db.query(
        "UPDATE app.recurrence_series SET weekdays = ARRAY[1,1] WHERE id = $1",
        [series],
      ),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      db.query("UPDATE app.recurrence_series SET list_id = $2 WHERE id = $1", [
        series,
        b.list,
      ]),
    ).rejects.toMatchObject({ code: "23503" });
    await expect(
      db.query(
        "UPDATE app.recurrence_series SET cancelled_at = now() WHERE id = $1",
        [series],
      ),
    ).rejects.toMatchObject({ code: "23514" });
    const device = await addSubscription(db, b.owner);
    await expect(
      db.query(
        "INSERT INTO app.notification_deliveries (job_id,subscription_id,user_id) VALUES ($1,$2,$3)",
        [id, device, a.owner],
      ),
    ).rejects.toMatchObject({ code: "23503" });
    const digest = randomUUID();
    const insertDigest = (key: string, revision: number) =>
      db.query(
        `INSERT INTO app.notification_jobs
       (id,user_id,kind,local_date,schedule_revision,scheduled_for_utc,next_attempt_at)
       VALUES ($1,$2,'digest','2026-11-23',$3,now(),now())`,
        [key, a.owner, revision],
      );
    await insertDigest(digest, 1);
    await expect(insertDigest(randomUUID(), 2)).rejects.toMatchObject({
      code: "23505",
    });
    await db.query(
      "UPDATE app.notification_jobs SET schedule_revision = 2 WHERE id = $1",
      [digest],
    );
    await expect(
      db.query(
        "UPDATE app.notification_jobs SET status = 'processing' WHERE id = $1",
        [digest],
      ),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("lets two workers claim distinct unlocked jobs and rotates an expired lease", async () => {
    const first = await addSeriesJob(db, a);
    const second = await addSeriesJob(db, b);
    const rowLock = await db.connect();
    try {
      await rowLock.query("BEGIN");
      await rowLock.query(
        "SELECT id FROM app.notification_jobs WHERE id = $1 FOR UPDATE",
        [first.id],
      );
      const other = await claim("recurrence", second.id);
      expect(await claimAutomationJob(db, ["recurrence"])).toBeUndefined();
      await rowLock.query("COMMIT");
      const original = await claim("recurrence", first.id);
      await expireLease(first.id);
      const replacement = await claim("recurrence", first.id);
      expect(replacement.lease_token).not.toBe(original.lease_token);
      const generate = vi.fn(async () => null);
      await processAutomationClaim(db, worker, { generate }, original);
      expect(generate).toHaveBeenCalledTimes(0);
      await processAutomationClaim(db, randomUUID(), { generate }, replacement);
      await processAutomationClaim(db, worker, { generate }, other);
      expect(generate).toHaveBeenCalledTimes(2);
    } finally {
      await rowLock.query("ROLLBACK");
      rowLock.release();
    }
  });

  it("prevents a claimed generator from recreating work after deletion wins", async () => {
    const { id, series } = await addSeriesJob(db, a);
    const job = await claim("recurrence", id);
    const insideDelete = Promise.withResolvers<void>();
    const commit = Promise.withResolvers<void>();
    const lists = createListService(db, undefined, async (...args) => {
      await cancelResourceWork(...args);
      insideDelete.resolve();
      await commit.promise;
    });
    const list = await lists.read(a.owner, a.list);
    const deleting = lists.delete(
      a.owner,
      a.list,
      `"${list.version}"`,
      randomUUID(),
    );
    const generate = vi.fn(async () => null);
    await insideDelete.promise;
    try {
      const contender = processAutomationClaim(db, worker, { generate }, job);
      commit.resolve();
      await Promise.all([deleting, contender]);
    } finally {
      commit.resolve();
    }
    await processAutomationClaim(db, randomUUID(), { generate }, job);
    expect(generate).toHaveBeenCalledTimes(0);
    expect(await status(id)).toBeUndefined();
    expect(
      (
        await db.query("SELECT 1 FROM app.recurrence_series WHERE id = $1", [
          series,
        ])
      ).rowCount,
    ).toBe(0);
  });

  it("serializes two generators and purges the full graph when generation commits first", async () => {
    const { id, series } = await addSeriesJob(db, a);
    const listService = createListService(db);
    const list = await listService.read(a.owner, a.list);
    const claims = await Promise.all([
      claimAutomationJob(db, ["recurrence"]),
      claimAutomationJob(db, ["recurrence"]),
    ]);
    expect(claims.filter(Boolean)).toHaveLength(1);
    const saved = Promise.withResolvers<string>();
    const commit = Promise.withResolvers<void>();
    const generate = vi.fn<NonNullable<AutomationHandlers["generate"]>>(
      async (client, scope) => {
        expect(scope.limit).toBe(100);
        saved.resolve((await createFixtureOccurrence(client, scope))!);
        await commit.promise;
        return null;
      },
    );
    const generating = processAutomationClaim(
      db,
      worker,
      { generate },
      claims.find(Boolean)!,
    );
    const occurrence = await saved.promise;
    // One occurrence insert advances the list ETag by one. Use the expected post-commit version.
    const deleting = listService.delete(
      a.owner,
      a.list,
      `"${list.version + 1}"`,
      randomUUID(),
    );
    try {
      await waitForOwnerWaiter();
    } finally {
      commit.resolve();
    }
    await Promise.all([generating, deleting]);
    expect(generate).toHaveBeenCalledTimes(1);
    expect(await status(id)).toBeUndefined();
    for (const [table, match, value] of [
      ["recurrence_series", "id", series],
      ["recurrence_template_subtasks", "series_id", series],
      ["recurrence_slots", "series_id", series],
      ["tasks", "id", occurrence],
    ]) {
      expect(
        (
          await db.query(`SELECT 1 FROM app.${table} WHERE ${match} = $1`, [
            value,
          ])
        ).rowCount,
      ).toBe(0);
    }
  });

  it("retains a deleted occurrence reservation and removes claimed descendant work and in-app content", async () => {
    const { id, series } = await addSeriesJob(db, a);
    const scope = {
      ownerId: a.owner,
      listId: a.list,
      seriesId: series,
      revision: 1,
      limit: 100,
    } as const;
    const occurrence = (await withOwnerTransaction(db, a.owner, (client) =>
      createFixtureOccurrence(client, scope),
    ))!;
    const { id: due } = await addDueJob(db, a);
    await db.query(
      `INSERT INTO app.in_app_notifications (id,user_id,job_id,list_id,task_id,kind,message_key)
       VALUES ($1,$2,$3,$4,$5,'due','fixture')`,
      [randomUUID(), a.owner, due, a.list, a.grandchild],
    );
    const claimed = await claim("due", due);
    const tasks = createTaskService(db);
    for (const taskId of [occurrence, a.parent]) {
      const task = await tasks.read(a.owner, taskId);
      await tasks.delete(a.owner, taskId, `"${task.version}"`, randomUUID());
    }
    const send = vi.fn<Push["send"]>(async () => "accepted");
    await processAutomationClaim(db, worker, pushHandler({ send }), claimed);
    expect(send).toHaveBeenCalledTimes(0);
    expect(await status(id)).toMatchObject({ status: "pending" });
    expect(await status(due)).toBeUndefined();
    expect(
      (
        await db.query(
          "SELECT 1 FROM app.in_app_notifications WHERE job_id = $1",
          [due],
        )
      ).rowCount,
    ).toBe(0);
    const {
      rows: [slot],
    } = await db.query(
      "SELECT task_id,deleted_at FROM app.recurrence_slots WHERE series_id = $1",
      [series],
    );
    expect(slot).toEqual({ task_id: null, deleted_at: expect.any(Date) });
    expect(
      await withOwnerTransaction(db, a.owner, (client) =>
        createFixtureOccurrence(client, scope),
      ),
    ).toBeNull();
  });

  it("cancels claimed work after completion or a schedule edit and suppresses historical due jobs", async () => {
    const stale = await addDueJob(db, a);
    const completed = await addDueJob(db, b);
    await addSubscription(db, a.owner);
    await addSubscription(db, b.owner);
    const jobs = await Promise.all([
      claimAutomationJob(db, ["due"]),
      claimAutomationJob(db, ["due"]),
    ]);
    const tasks = createTaskService(db);
    const task = await tasks.read(a.owner, a.grandchild);
    await tasks.edit(
      a.owner,
      a.grandchild,
      { due_date: null, due_time: null },
      `"${task.version}"`,
      randomUUID(),
    );
    const parent = await tasks.read(b.owner, b.parent);
    await tasks.edit(
      b.owner,
      b.parent,
      { status: "completed" },
      `"${parent.version}"`,
      randomUUID(),
    );
    const send = vi.fn<Push["send"]>(async () => "accepted");
    const push = pushHandler({ send });
    for (const job of jobs)
      await processAutomationClaim(db, worker, push, job!);
    const historical = await addDueJob(db, a, a.parent, 15, true);
    await dispatchAutomation(db, worker, push, stopped);
    for (const id of [stale.id, completed.id, historical.id])
      expect(await status(id)).toMatchObject({
        status: "cancelled",
        lease_token: null,
      });
    expect(send).toHaveBeenCalledTimes(0);
  });

  it("keeps owned jobs attached when a task subtree moves to another list", async () => {
    const { id } = await addDueJob(db, a);
    await addSubscription(db, a.owner);
    const tasks = createTaskService(db);
    const parent = await tasks.read(a.owner, a.parent);
    await tasks.edit(
      a.owner,
      a.parent,
      { list_id: a.inbox },
      `"${parent.version}"`,
      randomUUID(),
    );
    await deleteList();
    const send = vi.fn<Push["send"]>(async () => "accepted");
    await processAutomationClaim(
      db,
      worker,
      pushHandler({ send }),
      await claim("due", id),
    );
    expect(send).toHaveBeenCalledTimes(1);
    expect(await status(id)).toMatchObject({ status: "sent" });
  });

  it("runs current in-app digest work once and skips a previous local date", async () => {
    const current = randomUUID();
    const yesterday = randomUUID();
    await db.query(
      `INSERT INTO app.notification_jobs
       (id,user_id,kind,local_date,schedule_revision,scheduled_for_utc,next_attempt_at)
       SELECT j.id,u.id,'digest',(statement_timestamp() AT TIME ZONE u.timezone)::date - j.days_ago,
         p.schedule_revision,statement_timestamp(),statement_timestamp()
       FROM app.users u JOIN app.notification_preferences p ON p.user_id = u.id
       CROSS JOIN (VALUES ($2::uuid,0),($3::uuid,1)) AS j(id,days_ago)
       WHERE u.id = $1`,
      [a.owner, current, yesterday],
    );
    await addSubscription(db, a.owner);
    const send = vi.fn<Push["send"]>(async () => "accepted");
    const writeDigest = vi.fn<NonNullable<AutomationHandlers["writeDigest"]>>(
      async (client, job) => {
        await client.query(
          `INSERT INTO app.in_app_notifications (id,user_id,job_id,kind,message_key)
         VALUES ($1,$2,$3,'digest','fixture') ON CONFLICT (job_id) DO NOTHING`,
          [randomUUID(), job.user_id, job.id],
        );
      },
    );
    const handlers = { ...pushHandler({ send }), writeDigest };
    expect(await dispatchAutomation(db, worker, handlers, stopped)).toBe(2);
    expect(await dispatchAutomation(db, randomUUID(), handlers, stopped)).toBe(
      0,
    );
    expect(writeDigest).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledTimes(0);
    expect(await status(current)).toMatchObject({ status: "sent" });
    expect(await status(yesterday)).toMatchObject({ status: "cancelled" });
  });

  it("records each device once, retries only proven refusals, and exposes ambiguous acceptance", async () => {
    const { id } = await addDueJob(db, a);
    const devices = await Promise.all(
      Array.from({ length: 4 }, () => addSubscription(db, a.owner)),
    );
    await addSubscription(db, b.owner);
    const [accepted, transient, revoked, unknown] = devices;
    const send = vi.fn<Push["send"]>(async ({ subscriptionId }) => {
      if (subscriptionId === unknown) throw new Error("uncertain");
      if (subscriptionId === revoked) return "revoked";
      if (
        subscriptionId === transient &&
        send.mock.calls.filter(
          ([message]) => message.subscriptionId === transient,
        ).length === 1
      )
        return "retryable";
      return "accepted";
    });
    const push = pushHandler({ send });
    expect(await dispatchAutomation(db, worker, push, stopped)).toBe(4);
    const {
      rows: [retry],
    } = await db.query(
      `SELECT next_attempt_at > statement_timestamp() + interval '25 seconds' AS backed_off
       FROM app.notification_deliveries WHERE job_id = $1 AND subscription_id = $2`,
      [id, transient],
    );
    expect(retry.backed_off).toBe(true);
    expect(await status(id)).toMatchObject({ status: "pending" });
    await db.query(
      "UPDATE app.notification_jobs SET next_attempt_at = now() WHERE id = $1",
      [id],
    );
    await db.query(
      "UPDATE app.notification_deliveries SET next_attempt_at = now() WHERE job_id = $1 AND subscription_id = $2",
      [id, transient],
    );
    expect(await dispatchAutomation(db, randomUUID(), push, stopped)).toBe(1);
    expect(await dispatchAutomation(db, worker, push, stopped)).toBe(0);
    expect(await status(id)).toMatchObject({ status: "unknown" });
    const { rows } = await db.query(
      "SELECT subscription_id,state,attempts FROM app.notification_deliveries WHERE job_id = $1",
      [id],
    );
    expect(rows).toEqual(
      expect.arrayContaining([
        { subscription_id: accepted, state: "accepted", attempts: 1 },
        { subscription_id: transient, state: "accepted", attempts: 2 },
        { subscription_id: revoked, state: "failed", attempts: 1 },
        { subscription_id: unknown, state: "unknown", attempts: 1 },
      ]),
    );
    expect(
      (
        await db.query(
          "SELECT revoked_at FROM app.push_subscriptions WHERE id = $1",
          [revoked],
        )
      ).rows[0].revoked_at,
    ).toBeInstanceOf(Date);
    const keys = send.mock.calls
      .filter(([m]) => m.subscriptionId === transient)
      .map(([m]) => m.idempotencyKey);
    expect(keys).toEqual([`${id}:${transient}`, `${id}:${transient}`]);
  });

  it("keeps the DB transaction closed during the provider call and makes deletion wait", async () => {
    const { id } = await addDueJob(db, a);
    await addSubscription(db, a.owner);
    await addSubscription(db, a.owner);
    const entered = Promise.withResolvers<void>();
    const accept = Promise.withResolvers<PushOutcome>();
    const send = vi.fn<Push["send"]>(() => {
      entered.resolve();
      return accept.promise;
    });
    const push = pushHandler({ send });
    const processing = processAutomationClaim(
      db,
      worker,
      push,
      await claim("due", id),
    );
    await entered.promise;
    const deleting = deleteList();
    try {
      await waitForOwnerWaiter();
      const { rows } = await db.query(
        `SELECT a.xact_start FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid
         WHERE l.locktype = 'advisory' AND l.granted`,
      );
      expect(rows).toEqual([{ xact_start: null }]);
    } finally {
      accept.resolve("accepted");
    }
    await Promise.all([processing, deleting]);
    await dispatchAutomation(db, randomUUID(), push, stopped);
    expect(send).toHaveBeenCalledTimes(1);
    expect(await status(id)).toBeUndefined();
  });

  it("bounds an unresponsive provider and never retries the ambiguous call", async () => {
    const { id } = await addDueJob(db, a);
    await addSubscription(db, a.owner);
    const send = vi.fn<Push["send"]>(() => new Promise(() => {}));
    const push = pushHandler({ send });
    await processAutomationClaim(db, worker, push, await claim("due", id));
    expect(send.mock.calls[0][1].aborted).toBe(true);
    expect(await status(id)).toMatchObject({ status: "unknown" });
    await dispatchAutomation(db, randomUUID(), push, stopped);
    expect(send).toHaveBeenCalledTimes(1);
  }, 20_000);

  it("limits a work batch and finishes the current handoff before shutdown", async () => {
    const { id } = await addDueJob(db, a);
    for (let device = 0; device < 26; device++)
      await addSubscription(db, a.owner);
    const send = vi.fn<Push["send"]>(async () => "accepted");
    expect(
      await dispatchAutomation(db, worker, pushHandler({ send }), stopped),
    ).toBe(25);
    expect(send).toHaveBeenCalledTimes(25);
    expect(await status(id)).toMatchObject({ status: "pending" });
    const stopping = new AbortController();
    send.mockImplementation(async () => {
      stopping.abort();
      return "accepted";
    });
    expect(
      await dispatchAutomation(
        db,
        worker,
        pushHandler({ send }),
        stopping.signal,
      ),
    ).toBe(1);
    expect(await status(id)).toMatchObject({ status: "sent" });
  });

  it("discards a connection after losing the unlock reply", async () => {
    const separate = new pg.Pool({
      connectionString: database.runtimeUrl,
      max: 1,
    });
    let backend: number | undefined;
    try {
      separate.on("connect", (client: PoolClient) => {
        const query = client.query.bind(client) as (
          sql: string,
          ...args: unknown[]
        ) => Promise<QueryResult>;
        client.query = ((sql: string, ...args: unknown[]) => {
          if (sql.startsWith("SELECT pg_advisory_unlock"))
            throw new Error("uncertain unlock");
          return query(sql, ...args);
        }) as typeof client.query;
      });
      backend = (await separate.query("SELECT pg_backend_pid() AS pid")).rows[0]
        .pid;
      const { id } = await addDueJob(db, a);
      await addSubscription(db, a.owner);
      const send = vi.fn<Push["send"]>(async () => "accepted");
      await expect(
        processAutomationClaim(
          separate,
          worker,
          pushHandler({ send }),
          await claim("due", id),
        ),
      ).rejects.toThrow("uncertain unlock");
      expect(
        (await separate.query("SELECT pg_backend_pid() AS pid")).rows[0].pid,
      ).not.toBe(backend);
      await deleteList();
      expect(send).toHaveBeenCalledTimes(1);
    } finally {
      await separate.end();
    }
  });

  it("rolls back a killed generator before commit and recovers by replacing its lease", async () => {
    const { id, series } = await addSeriesJob(db, a);
    const original = await claim("recurrence", id);
    const { task } = await crashWorker("before-commit", original);
    // Acquiring the owner lock waits for PostgreSQL to finish rolling back the dead session.
    await withOwnerTransaction(db, a.owner, async () => {});
    expect(task).toEqual(expect.any(String));
    expect(
      (await db.query("SELECT 1 FROM app.tasks WHERE id = $1", [task]))
        .rowCount,
    ).toBe(0);
    expect(
      (
        await db.query(
          "SELECT 1 FROM app.recurrence_slots WHERE series_id = $1",
          [series],
        )
      ).rowCount,
    ).toBe(0);
    await expireLease(id);
    const reclaimed = await claim("recurrence", id);
    const generate = vi.fn<NonNullable<AutomationHandlers["generate"]>>(
      async (client, scope) => {
        await createFixtureOccurrence(client, scope);
        return null;
      },
    );
    await processAutomationClaim(db, randomUUID(), { generate }, reclaimed);
    expect(generate).toHaveBeenCalledTimes(1);
    expect(
      (
        await db.query(
          "SELECT 1 FROM app.recurrence_slots WHERE series_id = $1",
          [series],
        )
      ).rowCount,
    ).toBe(1);
  });

  it.each(["after-commit", "after-acceptance"] as const)(
    "fences deletion across a worker process crash %s and recovers without a new handoff",
    async (checkpoint) => {
      const { id } = await addDueJob(db, a);
      await addSubscription(db, a.owner);
      const claimed = await claim("due", id);
      await crashWorker(checkpoint, claimed);
      await expireLease(id);
      await expect(
        db.query(
          "UPDATE app.notification_jobs SET lease_token = $2 WHERE id = $1",
          [id, randomUUID()],
        ),
      ).rejects.toMatchObject({ code: "23001" });
      const send = vi.fn<Push["send"]>(async () => "accepted");
      const push = pushHandler({ send });
      expect(await dispatchAutomation(db, randomUUID(), push, stopped)).toBe(0);
      await expect(deleteList()).rejects.toMatchObject({
        code: "AUTOMATION_BUSY",
        retryAfter: 2,
      });
      expect(await resolveStoppedWorkerHandoff(db, randomUUID(), claimed)).toBe(
        false,
      );
      expect(await resolveStoppedWorkerHandoff(db, worker, claimed)).toBe(true);
      expect(await status(id)).toMatchObject({
        status: "unknown",
        lease_token: null,
      });
      await deleteList();
      await dispatchAutomation(db, randomUUID(), push, stopped);
      expect(send).toHaveBeenCalledTimes(0);
    },
  );

  it("blocks deletion if the pinned backend disappears after commit before the live worker resumes", async () => {
    const separate = new pg.Pool({
      connectionString: database.runtimeUrl,
      max: 1,
    });
    const committed = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    const lost = Promise.withResolvers<void>();
    separate.on("connect", (client: PoolClient) => {
      client.once("error", () => lost.resolve());
      const query = client.query.bind(client) as (
        sql: string,
        ...args: unknown[]
      ) => Promise<QueryResult>;
      client.query = ((sql: string, ...args: unknown[]) => {
        const result = query(sql, ...args);
        if (sql !== "COMMIT") return result;
        return result.then(async (committedResult) => {
          committed.resolve();
          await resume.promise;
          return committedResult;
        });
      }) as typeof client.query;
    });
    try {
      const { id } = await addDueJob(db, a);
      await addSubscription(db, a.owner);
      const claimed = await claim("due", id);
      const backend = (await separate.query("SELECT pg_backend_pid() AS pid"))
        .rows[0].pid;
      const send = vi.fn<Push["send"]>(async () => "accepted");
      const finished = expect(
        processAutomationClaim(
          separate,
          worker,
          pushHandler({ send }),
          claimed,
        ),
      ).rejects.toMatchObject({ name: "AbortError" });
      await committed.promise;
      const result = await db.query(
        "SELECT pg_terminate_backend($1,5000) AS terminated",
        [backend],
      );
      expect(result.rows[0].terminated).toBe(true);
      await lost.promise;
      try {
        await expect(deleteList()).rejects.toMatchObject({
          code: "AUTOMATION_BUSY",
        });
      } finally {
        resume.resolve();
      }
      await finished;
      expect(send).toHaveBeenCalledTimes(0);
      expect(await resolveStoppedWorkerHandoff(db, worker, claimed)).toBe(true);
      await deleteList();
    } finally {
      resume.resolve();
      await separate.end();
    }
  });

  it("stops claiming work when shutting down and runs account mail independently of web requests", async () => {
    const { id } = await addSeriesJob(db, a);
    const stopping = new AbortController();
    const accountMail = vi.fn(async () => {
      stopping.abort();
      return 1;
    });
    const generate = vi.fn(async () => null);
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      await runWorker(db, stopping.signal, {
        accountMail,
        automation: { generate },
      });
      expect(accountMail).toHaveBeenCalledTimes(1);
      expect(generate).toHaveBeenCalledTimes(0);
      expect(await status(id)).toMatchObject({
        status: "pending",
        lease_token: null,
      });
      expect(log.mock.calls.map(([value]) => JSON.parse(value).code)).toEqual([
        "WORKER_STARTED",
        "WORKER_STOPPED",
      ]);
    } finally {
      log.mockRestore();
    }
  });
});

it("shares one owner lock key across UUID casing", () => {
  const owner = randomUUID();
  expect(ownerLockKey(owner)).toBe(ownerLockKey(owner.toUpperCase()));
});
