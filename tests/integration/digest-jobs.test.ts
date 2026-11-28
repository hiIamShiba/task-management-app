import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { Temporal } from "temporal-polyfill";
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
import {
  notificationSchema,
  notificationsPageSchema,
} from "../../src/contracts/notifications.ts";
import { createResourceHandlers } from "../../src/server/api/resource-handlers.ts";
import {
  createSession,
  updateAccount,
} from "../../src/server/auth/accounts.ts";
import { claimAutomationJob } from "../../src/server/automation/queue.ts";
import {
  dispatchAutomation,
  processAutomationClaim,
} from "../../src/server/automation/worker.ts";
import { withOwnerTransaction } from "../../src/server/db/transaction.ts";
import { digestCalendar } from "../../src/server/notifications/digest-calendar.ts";
import { planDueDigests } from "../../src/server/notifications/digest-plan.ts";
import {
  prepareDigestPush,
  writeDigest,
} from "../../src/server/notifications/digest.ts";
import type { Push } from "../../src/server/ports.ts";
import { createListService } from "../../src/server/services/lists.ts";
import { createNotificationService } from "../../src/server/services/notifications.ts";
import { createTaskService } from "../../src/server/services/tasks.ts";
import {
  addDueJob,
  addSeriesJob,
  addSubscription,
  waitForAdvisoryLockWaiter,
} from "../support/automation-fixtures.ts";
import { createDisposableDatabase } from "../support/disposable-database.mjs";
import { seedOwners } from "../support/fixtures.ts";

const config = {
  origin: "https://tasks.example.test",
  secure: true,
  secret: "界".repeat(16),
};
const fixtureHash = "fixture-only-not-a-real-hash";
const signal = new AbortController().signal;
const etag = (version: number) => `"${version}"`;

describe("M15 Daily Summary", () => {
  let db: Awaited<ReturnType<typeof createDisposableDatabase>>;
  let owners: Awaited<ReturnType<typeof seedOwners>>;
  let sessions: Awaited<ReturnType<typeof createSession>>[];
  let service: ReturnType<typeof createNotificationService>;
  const routes = createResourceHandlers(
    async () => db.pool,
    () => config,
  );
  const owner = () => owners[0].owner;

  beforeAll(async () => {
    db = await createDisposableDatabase(process.env);
    service = createNotificationService(db.pool);
  });
  beforeEach(async () => {
    owners = await seedOwners(db.pool);
    sessions = await Promise.all(
      owners.map((entry) =>
        createSession(db.pool, entry.owner, fixtureHash, config.secret),
      ),
    );
    const other = await service.preferences(owners[1].owner);
    await service.patchPreferences(
      owners[1].owner,
      { daily_summary_enabled: false },
      etag(other.version),
    );
  });
  afterEach(async () => {
    await db.pool.query("DELETE FROM app.users WHERE id = ANY($1)", [
      owners.map((entry) => entry.owner),
    ]);
  });
  afterAll(async () => await db?.dispose());

  const run = (push?: Push) =>
    dispatchAutomation(
      db.pool,
      randomUUID(),
      {
        planDigests: planDueDigests,
        writeDigest,
        ...(push
          ? { push: { prepare: prepareDigestPush, transport: push } }
          : {}),
      },
      signal,
    );

  function request(
    path: string,
    user = 0,
    data?: unknown,
    version?: number,
    omitCsrf = false,
  ) {
    return new NextRequest(`${config.origin}/api/v1/${path}`, {
      method: data ? "PATCH" : "GET",
      headers: {
        Cookie: `__Host-task_session=${sessions[user].token}`,
        ...(data
          ? {
              Origin: config.origin,
              "Content-Type": "application/json",
              ...(!omitCsrf ? { "X-CSRF-Token": sessions[user].csrf } : {}),
            }
          : {}),
        ...(version === undefined ? {} : { "If-Match": etag(version) }),
      },
      body: data ? JSON.stringify(data) : undefined,
    });
  }

  async function setTimezone(timezone: string, locale?: "vi" | "en") {
    const current = sessions[0];
    const user = await updateAccount(
      db.pool,
      current.token,
      config.secret,
      {
        user: current.user,
        csrfHash: "",
      },
      current.csrf,
      etag(current.user.version),
      { timezone, locale },
    );
    sessions[0] = { ...current, user };
    return user;
  }

  async function setTime(
    time: string,
    options: { inApp?: boolean; push?: boolean } = {},
  ) {
    const current = await service.preferences(owner());
    return service.patchPreferences(
      owner(),
      {
        daily_summary_local_time: time,
        daily_summary_enabled: options.inApp,
        daily_summary_push_enabled: options.push,
      },
      etag(current.version),
    );
  }

  async function jobs() {
    const { rows } = await db.pool.query<{
      id: string;
      date: string;
      scheduled: Date;
      status: string;
    }>(
      `SELECT id, local_date::text AS date, scheduled_for_utc AS scheduled, status
       FROM app.notification_jobs WHERE user_id = $1 AND kind = 'digest' ORDER BY local_date`,
      [owner()],
    );
    return rows;
  }

  it("defaults to 06:00, replans 07:30 and profile timezone atomically, and keeps same-date identity", async () => {
    const zone = "Asia/Ho_Chi_Minh";
    const now = new Date();
    await planDueDigests(db.pool, signal);
    const initial = await routes.notificationPreferences(
      request("notification-preferences"),
    );
    expect(initial.headers.get("cache-control")).toBe("no-store");
    const settings = await initial.json();
    expect(settings).toMatchObject({
      daily_summary_enabled: true,
      daily_summary_push_enabled: false,
      daily_summary_local_time: "06:00",
      timezone: zone,
    });
    const [first] = await jobs();
    expect(first.scheduled.toISOString()).toBe(
      digestCalendar(now, "06:00", zone).scheduledAt,
    );
    expect(
      (
        await routes.editNotificationPreferences(
          request(
            "notification-preferences",
            0,
            { daily_summary_local_time: "07:30" },
            settings.version,
            true,
          ),
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await routes.editNotificationPreferences(
          request(
            "notification-preferences",
            0,
            { daily_summary_local_time: "24:00" },
            settings.version,
          ),
        )
      ).status,
    ).toBe(422);
    const updated = await routes.editNotificationPreferences(
      request(
        "notification-preferences",
        0,
        { daily_summary_local_time: "07:30" },
        settings.version,
      ),
    );
    expect(updated.status).toBe(200);
    expect(updated.headers.get("etag")).toBe(etag(settings.version + 1));
    expect(
      (
        await routes.editNotificationPreferences(
          request(
            "notification-preferences",
            0,
            { daily_summary_local_time: "08:00" },
            settings.version,
          ),
        )
      ).status,
    ).toBe(409);
    expect(await jobs()).toEqual([
      {
        ...first,
        scheduled: new Date(digestCalendar(now, "07:30", zone).scheduledAt),
      },
    ]);
    await setTimezone(zone, "vi");
    expect((await jobs())[0].id).toBe(first.id);
    const secondZone = "Asia/Bangkok";
    await setTimezone(secondZone);
    const [changed] = await jobs();
    expect(changed.id).toBe(first.id);
    const disabled = await setTime("07:30", { inApp: false });
    expect((await jobs())[0].status).toBe("cancelled");
    await service.patchPreferences(
      owner(),
      { daily_summary_enabled: true },
      etag(disabled.version),
    );
    expect(await jobs()).toEqual([{ ...changed, status: "pending" }]);
  });

  it("shows disjoint ranked previews, pages through the group, and removes completed or deleted task details", async () => {
    const now = new Date();
    const zone = ["UTC", "Pacific/Kiritimati", "Pacific/Pago_Pago"].find(
      (candidate) => {
        const { date, sunday } = digestCalendar(now, "00:00", candidate);
        return date !== sunday;
      },
    )!;
    await setTimezone(zone);
    await setTime("00:00");
    const { date, sunday } = digestCalendar(now, "00:00", zone);
    const tasks = createTaskService(db.pool);
    const create = (title: string, extra = {}) =>
      tasks.create(owner(), { title, due_date: date, ...extra });
    const dateOnly = await create("High date only", { priority: "high" });
    const late = await create("High later", {
      priority: "high",
      due_time: "21:00",
    });
    const early = await create("High earlier", {
      priority: "high",
      due_time: "10:00",
    });
    const urgent = await create("Urgent", { priority: "urgent" });
    const medium = await create("Medium");
    const low = await create("Low sixth", { priority: "low" });
    const removed = await create("Never show completed");
    const following = await create("This Sunday", {
      due_date: sunday,
      list_id: owners[0].list,
    });
    await create("Next week", {
      due_date: Temporal.PlainDate.from(sunday).add({ days: 1 }).toString(),
    });
    await tasks.edit(
      owner(),
      removed.id,
      { status: "completed" },
      etag(removed.version),
      randomUUID(),
    );
    await Promise.all([run(), run()]);
    const list = await routes.notifications(request("notifications?limit=1"));
    const {
      items: [item],
      next_cursor,
    } = notificationsPageSchema.parse(await list.json());
    expect(next_cursor).toBeNull();
    expect(item.today.total).toBe(6);
    expect(item.today.tasks.map(({ id }) => id)).toEqual([
      urgent.id,
      early.id,
      late.id,
      dateOnly.id,
      medium.id,
    ]);
    expect(item.this_week.tasks.map(({ id }) => id)).toEqual([following.id]);
    const context = { params: Promise.resolve({ id: item.id }) };
    const full = await routes.notification(
      request(`notifications/${item.id}?group=today&page=1`),
      context,
    );
    expect(
      notificationSchema.parse(await full.json()).today.tasks.at(-1)?.id,
    ).toBe(low.id);
    expect(
      (
        await routes.notification(
          request(`notifications/${item.id}`, 1),
          context,
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await routes.markNotificationRead(
          request(`notifications/${item.id}`, 1, { read: true }),
          context,
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await routes.markNotificationRead(
          request(
            `notifications/${item.id}`,
            0,
            { read: true },
            undefined,
            true,
          ),
          context,
        )
      ).status,
    ).toBe(403);
    const mark = () =>
      routes.markNotificationRead(
        request(`notifications/${item.id}`, 0, { read: true }),
        context,
      );
    const first = await (await mark()).json();
    expect(await (await mark()).json()).toEqual(first);
    await tasks.edit(
      owner(),
      urgent.id,
      { status: "completed" },
      etag(urgent.version),
      randomUUID(),
    );
    const listService = createListService(db.pool);
    const taskList = await listService.read(owner(), owners[0].list);
    await listService.delete(
      owner(),
      taskList.id,
      etag(taskList.version),
      randomUUID(),
    );
    const after = await service.get(owner(), item.id);
    expect(after.read_at).toBe(first.read_at);
    expect(after.today.total).toBe(5);
    expect(after.today.tasks.map(({ id }) => id)).not.toContain(urgent.id);
    expect(after.this_week).toEqual({ total: 0, tasks: [] });
  });

  it("recovers today's summary after downtime and preserves device outcomes across retry", async () => {
    await setTimezone("UTC", "vi");
    await setTime("00:00", { push: true });
    const [today] = await jobs();
    const yesterday = Temporal.PlainDate.from(today.date)
      .subtract({ days: 1 })
      .toString();
    await db.pool.query(
      `INSERT INTO app.notification_jobs (id, user_id, kind, local_date, schedule_revision, scheduled_for_utc, next_attempt_at)
       SELECT $1, user_id, 'digest', $2, schedule_revision, $2::date::timestamp AT TIME ZONE 'UTC', $2::date::timestamp AT TIME ZONE 'UTC'
       FROM app.notification_preferences WHERE user_id = $3`,
      [randomUUID(), yesterday, owner()],
    );
    await db.pool.query(
      "UPDATE app.digest_plans SET next_plan_at = '-infinity' WHERE user_id = $1",
      [owner()],
    );
    const accepted = await addSubscription(db.pool, owner());
    const retried = await addSubscription(db.pool, owner());
    const ambiguous = await addSubscription(db.pool, owner());
    let retry = false;
    const send = vi.fn<Push["send"]>(async ({ subscriptionId }) => {
      if (subscriptionId === ambiguous) return "unknown";
      if (subscriptionId === retried && !retry) return "retryable";
      return "accepted";
    });
    await planDueDigests(db.pool, signal);
    // A locked job cannot be deferred immediately and is recovered after its lease expires.
    await withOwnerTransaction(db.pool, owner(), async (client) => {
      const claim = await claimAutomationJob(db.pool, ["digest"]);
      expect(claim?.id).toBe(today.id);
      await client.query(
        "SELECT id FROM app.notification_jobs WHERE id = $1 FOR UPDATE",
        [today.id],
      );
      await processAutomationClaim(
        db.pool,
        randomUUID(),
        {
          writeDigest,
          push: { prepare: prepareDigestPush, transport: { send } },
        },
        claim!,
      );
    });
    expect(send).not.toHaveBeenCalled();
    expect(await jobs()).toMatchObject([
      { date: yesterday, status: "cancelled" },
      { id: today.id, status: "processing" },
    ]);
    await db.pool.query(
      "UPDATE app.notification_jobs SET lease_until = statement_timestamp() WHERE id = $1",
      [today.id],
    );
    await run({ send });
    expect(
      send.mock.calls.map(([message]) => message.subscriptionId).sort(),
    ).toEqual([accepted, retried, ambiguous].sort());
    expect(send.mock.calls[0][0].notification).toMatchObject({
      title: "Tóm tắt hằng ngày của bạn",
      path: "/app/notifications",
    });
    expect(await jobs()).toMatchObject([
      { date: yesterday, status: "cancelled" },
      { id: today.id, status: "pending" },
    ]);
    retry = true;
    await db.pool.query(
      "UPDATE app.notification_jobs SET next_attempt_at = statement_timestamp() WHERE id = $1",
      [today.id],
    );
    await db.pool.query(
      "UPDATE app.notification_deliveries SET next_attempt_at = statement_timestamp() WHERE job_id = $1 AND state = 'pending'",
      [today.id],
    );
    await run({ send });
    expect(
      send.mock.calls
        .map(([message]) => message.subscriptionId)
        .filter((id) => id === retried),
    ).toHaveLength(2);
    expect(send).toHaveBeenCalledTimes(4);
    expect((await jobs())[1].status).toBe("unknown");
    expect((await service.list(owner(), { limit: 20 })).items).toHaveLength(1);
    await setTime("00:01");
    await run({ send });
    expect((await jobs())[1]).toMatchObject({
      id: today.id,
      status: "unknown",
    });
    expect(send).toHaveBeenCalledTimes(4);
  });

  it("delivers push independently when the in-app channel is disabled", async () => {
    await setTime("00:00", { inApp: false, push: true });
    await addSubscription(db.pool, owner());
    const send = vi.fn<Push["send"]>(async () => "accepted");
    await run({ send });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0].notification?.path).toBe("/app/today");
    expect((await service.list(owner(), { limit: 20 })).items).toEqual([]);
  });

  it("redacts a deleted list between digest devices and invalidates its already claimed reminders and recurrence", async () => {
    await setTimezone("UTC", "en");
    await setTime("00:00", { push: true });
    const [{ date }] = await jobs();
    const fixture = owners[0];
    await addDueJob(db.pool, fixture, fixture.grandchild);
    await addSeriesJob(db.pool, fixture);
    const due = (await claimAutomationJob(db.pool, ["due"]))!;
    const recurrence = (await claimAutomationJob(db.pool, ["recurrence"]))!;
    await createTaskService(db.pool).create(owner(), {
      title: "Deleted membership",
      due_date: date,
      list_id: fixture.list,
    });
    const lists = createListService(db.pool);
    const list = await lists.read(owner(), fixture.list);
    await addSubscription(db.pool, owner());
    await addSubscription(db.pool, owner());
    const digest = (await claimAutomationJob(db.pool, ["digest"]))!;
    const entered = Promise.withResolvers<void>();
    const accepted = Promise.withResolvers<"accepted">();
    const send = vi.fn<Push["send"]>(() => {
      entered.resolve();
      return accepted.promise;
    });
    const generate = vi.fn(async () => null);
    const handlers = {
      writeDigest,
      generate,
      push: { prepare: prepareDigestPush, transport: { send } },
    };
    const first = processAutomationClaim(
      db.pool,
      randomUUID(),
      handlers,
      digest,
    );
    await entered.promise;
    const before = (await service.list(owner(), { limit: 20 })).items[0];
    expect(
      before.today.tasks.some((task) => task.title === "Deleted membership"),
    ).toBe(true);
    const deleting = lists.delete(
      owner(),
      list.id,
      etag(list.version),
      randomUUID(),
    );
    try {
      await waitForAdvisoryLockWaiter(db.pool);
    } finally {
      accepted.resolve("accepted");
      await Promise.all([first, deleting]);
    }
    await processAutomationClaim(db.pool, randomUUID(), handlers, due);
    await processAutomationClaim(db.pool, randomUUID(), handlers, recurrence);
    expect(send).toHaveBeenCalledTimes(1);
    expect(generate).not.toHaveBeenCalled();
    await run({ send });
    expect(send).toHaveBeenCalledTimes(2);
    expect(Number(send.mock.calls[0][0].parameters.todayCount)).toBeGreaterThan(
      0,
    );
    expect(send.mock.calls[1][0].parameters).toEqual({
      todayCount: "0",
      weekCount: "0",
    });
    expect((await service.get(owner(), before.id)).today).toEqual({
      total: 0,
      tasks: [],
    });
  });
});
