import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createResourceHandlers } from "../../src/server/api/resource-handlers.ts";
import { createSession } from "../../src/server/auth/accounts.ts";
import {
  addSeriesJob,
  addSubscription,
} from "../support/automation-fixtures.ts";
import { createDisposableDatabase } from "../support/disposable-database.mjs";
import { seedOwners } from "../support/fixtures.ts";

const config = {
  origin: "https://tasks.example.test",
  secret: "release-verification-secret-for-disposable-sessions",
  secure: true,
};

describe("AT-01 public ID routes", () => {
  let database: Awaited<ReturnType<typeof createDisposableDatabase>>;
  let owners: Awaited<ReturnType<typeof seedOwners>>;
  let sessions: Awaited<ReturnType<typeof createSession>>[];
  let series: string;
  let device: string;
  let notification: string;
  const routes = createResourceHandlers(
    async () => database.pool,
    () => config,
  );

  beforeAll(async () => {
    database = await createDisposableDatabase(process.env);
    const { pool } = database;
    owners = await seedOwners(pool);
    sessions = await Promise.all(
      owners.map(({ owner }) =>
        createSession(
          pool,
          owner,
          "fixture-only-not-a-real-hash",
          config.secret,
        ),
      ),
    );
    ({ series } = await addSeriesJob(pool, owners[0]));
    device = await addSubscription(pool, owners[0].owner);
    notification = randomUUID();
    await pool.query(
      `WITH job AS (
         INSERT INTO app.notification_jobs (id, user_id, kind, local_date, schedule_revision,
           scheduled_for_utc, next_attempt_at, status)
         VALUES ($1, $2, 'digest', '2026-11-22', 1, statement_timestamp(), statement_timestamp(), 'sent')
         RETURNING id, user_id
       )
       INSERT INTO app.in_app_notifications (id, user_id, job_id, kind, message_key)
       SELECT $3, user_id, id, 'digest', 'summary.title' FROM job`,
      [randomUUID(), owners[0].owner, notification],
    );
  });
  afterAll(async () => await database?.dispose());

  function request(
    path: string,
    user: number | null,
    method: string,
    data?: unknown,
  ) {
    const session = user === null ? undefined : sessions[user];
    return new NextRequest(`${config.origin}/api/v1/${path}`, {
      method,
      headers: {
        Origin: config.origin,
        ...(session
          ? {
              Cookie: `__Host-task_session=${session.token}`,
              "X-CSRF-Token": session.csrf,
            }
          : {}),
        ...(data === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
  }

  it("returns the same foreign and missing result for every ID method before checking resource versions", async () => {
    const { list, parent, child } = owners[0];
    const checks = [
      [routes.list, "lists", list, "GET"],
      [routes.renameList, "lists", list, "PATCH", { name: "Attempted update" }],
      [routes.deleteList, "lists", list, "DELETE"],
      [routes.task, "tasks", parent, "GET"],
      [routes.task, "tasks", child, "GET"],
      [
        routes.editTask,
        "tasks",
        parent,
        "PATCH",
        { title: "Attempted update" },
      ],
      [routes.deleteTask, "tasks", parent, "DELETE"],
      [
        routes.createSubtask,
        "tasks",
        `${parent}/subtasks`,
        "POST",
        { title: "Attempted child" },
      ],
      [routes.series, "recurrence-series", series, "GET"],
      [
        routes.editSeries,
        "recurrence-series",
        series,
        "PATCH",
        { template: { title: "Attempted update" } },
      ],
      [routes.deleteSeries, "recurrence-series", series, "DELETE"],
      [routes.revokePush, "push-subscriptions", device, "DELETE"],
      [routes.notification, "notifications", notification, "GET"],
      [
        routes.markNotificationRead,
        "notifications",
        notification,
        "PATCH",
        { read: true },
      ],
    ] as const;
    for (const [route, collection, suffix, method, data] of checks) {
      const [foreignId, childPath] = suffix.split("/");
      const invoke = (id: string, user: number | null) =>
        route(
          request(
            [collection, id, childPath].filter(Boolean).join("/"),
            user,
            method,
            data,
          ),
          { params: Promise.resolve({ id }) },
        );
      const caseName = `${method} ${collection}/:id${childPath ? `/${childPath}` : ""}`;
      expect((await invoke(foreignId, null)).status, caseName).toBe(401);
      const foreign = await invoke(foreignId, 1);
      const missing = await invoke(randomUUID(), 1);
      expect(foreign.status, caseName).toBe(404);
      expect(missing.status, caseName).toBe(404);
      expect(foreign.headers.get("cache-control"), caseName).toBe("no-store");
      expect((await foreign.json()).error, caseName).toEqual(
        (await missing.json()).error,
      );
    }
    expect(
      (
        await routes.task(request(`tasks/${parent}`, 0, "GET"), {
          params: Promise.resolve({ id: parent }),
        })
      ).status,
    ).toBe(200);
    const ownerNotification = await routes.notification(
      request(`notifications/${notification}`, 0, "GET"),
      {
        params: Promise.resolve({ id: notification }),
      },
    );
    expect(await ownerNotification.json()).toMatchObject({
      id: notification,
      read_at: null,
    });
  });

  it("ties notification cursors to the account and sends owned data without a shared-cache lifetime", async () => {
    const { pool } = database;
    await pool.query(
      `WITH job AS (
         INSERT INTO app.notification_jobs (id, user_id, kind, local_date, schedule_revision,
           scheduled_for_utc, next_attempt_at, status)
         VALUES ($1, $2, 'digest', '2026-11-21', 1, statement_timestamp(), statement_timestamp(), 'sent')
         RETURNING id, user_id
       )
       INSERT INTO app.in_app_notifications (id, user_id, job_id, kind, message_key, created_at)
       SELECT $3, user_id, id, 'digest', 'summary.title', statement_timestamp() - interval '1 day'
       FROM job`,
      [randomUUID(), owners[0].owner, randomUUID()],
    );
    const first = await routes.notifications(
      request("notifications?limit=1", 0, "GET"),
    );
    expect(first.headers.get("cache-control")).toBe("no-store");
    const { items, next_cursor } = await first.json();
    expect(items).toMatchObject([{ id: notification }]);
    expect(next_cursor).toEqual(expect.any(String));
    const path = `notifications?limit=1&cursor=${encodeURIComponent(next_cursor)}`;
    const later = await routes.notifications(request(path, 0, "GET"));
    expect(await later.json()).toMatchObject({
      items: [{ local_date: "2026-11-21" }],
      next_cursor: null,
    });
    const outsider = await routes.notifications(request(path, 1, "GET"));
    expect(outsider.status).toBe(422);
    expect(
      await (
        await routes.notifications(request("notifications", 1, "GET"))
      ).json(),
    ).toEqual({ items: [], next_cursor: null });
  });
});
