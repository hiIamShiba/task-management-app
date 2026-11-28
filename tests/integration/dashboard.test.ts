import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  dashboardCountsSchema,
  taskCollectionPageSchema,
} from "../../src/contracts/resources.ts";
import { createResourceHandlers } from "../../src/server/api/resource-handlers.ts";
import { createSession } from "../../src/server/auth/accounts.ts";
import { createTaskService } from "../../src/server/services/tasks.ts";
import { createDisposableDatabase } from "../support/disposable-database.mjs";
import { seedOwners } from "../support/fixtures.ts";

const config = {
  origin: "https://tasks.example.test",
  secret: "界".repeat(16),
  secure: true,
  ipHeader: "x-task-client-ip",
};

describe("AT-10 dashboard counts against PostgreSQL", () => {
  let database: Awaited<ReturnType<typeof createDisposableDatabase>>;
  let owners: Awaited<ReturnType<typeof seedOwners>>;
  let token: string;
  let service: ReturnType<typeof createTaskService>;
  let now = "2027-03-14T16:59:59.999Z";
  const routes = createResourceHandlers(
    async () => database.pool,
    () => config,
    { now: () => new Date(now) },
  );

  beforeAll(async () => {
    database = await createDisposableDatabase(process.env);
    owners = await seedOwners(database.pool);
    const session = await createSession(
      database.pool,
      owners[0].owner,
      "fixture-only-not-a-real-hash",
      config.secret,
    );
    token = session.token;
    service = createTaskService(database.pool);
  });
  afterAll(async () => await database?.dispose());

  function request(
    path: "dashboard" | "tasks",
    params: Record<string, string>,
    authenticated = true,
  ) {
    return new NextRequest(
      `${config.origin}/api/v1/${path}?${new URLSearchParams(params)}`,
      {
        headers: authenticated
          ? { Cookie: `__Host-task_session=${token}` }
          : {},
      },
    );
  }

  async function counts(params: Record<string, string>) {
    const response = await routes.dashboard(request("dashboard", params));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    return dashboardCountsSchema.parse(await response.json());
  }

  async function overduePage(params: Record<string, string>) {
    const response = await routes.tasks(
      request("tasks", { ...params, view: "overdue" }),
    );
    expect(response.status).toBe(200);
    return taskCollectionPageSchema.parse(await response.json());
  }

  async function matchesTaskResults(filters: Record<string, string>) {
    const response = await routes.tasks(
      request("tasks", { status: "all", ...filters }),
    );
    expect(response.status).toBe(200);
    const { items, total_count } = taskCollectionPageSchema.parse(
      await response.json(),
    );
    const active = items.filter((task) => task.status !== "completed");
    expect(items).toHaveLength(total_count!);
    const overdue = active.filter(
      ({ due_boundary_utc }) =>
        due_boundary_utc && Date.parse(due_boundary_utc) <= Date.parse(now),
    );
    expect(await counts(filters)).toEqual({
      active: active.length,
      completed: items.length - active.length,
      overdue: overdue.length,
    });
    const page = await overduePage(filters);
    expect(page.total_count).toBe(overdue.length);
    expect(page.items.map(({ id }) => id)).toEqual(overdue.map(({ id }) => id));
  }

  it("shares task predicates, isolates owners, and reflects committed subtree mutations", async () => {
    const [a, b] = owners;
    const search = "Dashboard_%";
    const filters = { list_id: a.list, search };
    expect(await counts(filters)).toEqual({
      active: 0,
      completed: 0,
      overdue: 0,
    });
    const root = await service.create(a.owner, {
      title: search,
      list_id: a.list,
      due_date: "2027-03-14",
      priority: "high",
    });
    await service.createSubtask(a.owner, root.id, {
      title: "Child",
      description: search.toLowerCase(),
      due_date: "2027-03-13",
    });
    await service.create(a.owner, {
      title: search,
      status: "completed",
      due_date: "2027-03-12",
    });
    await service.create(b.owner, {
      title: search,
      list_id: b.list,
      due_date: "2027-03-12",
    });
    await service.create(a.owner, { title: "Dashboardab", list_id: a.list });

    expect(await counts({ search })).toEqual({
      active: 2,
      completed: 1,
      overdue: 1,
    });
    await matchesTaskResults({ search });
    await matchesTaskResults(filters);
    await matchesTaskResults({ search, status: "completed" });
    await matchesTaskResults({
      ...filters,
      priority: "high",
      status: "todo",
      date_from: "2027-03-14",
      date_to: "2027-03-14",
    });
    expect(
      (await routes.dashboard(request("dashboard", { list_id: b.list })))
        .status,
    ).toBe(404);
    expect(
      (await routes.dashboard(request("dashboard", {}, false))).status,
    ).toBe(401);
    expect(
      (
        await routes.dashboard(
          request("dashboard", {
            date_from: "2027-03-15",
            date_to: "2027-03-14",
          }),
        )
      ).status,
    ).toBe(422);

    const current = await service.read(a.owner, root.id);
    const completed = await service.edit(
      a.owner,
      root.id,
      { status: "completed" },
      `"${current.version}"`,
      randomUUID(),
    );
    expect(await counts(filters)).toEqual({
      active: 0,
      completed: 2,
      overdue: 0,
    });
    const reopened = await service.edit(
      a.owner,
      root.id,
      { status: "todo" },
      `"${completed.version}"`,
      randomUUID(),
    );
    expect(await counts(filters)).toEqual({
      active: 1,
      completed: 1,
      overdue: 0,
    });
    await service.delete(
      a.owner,
      root.id,
      `"${reopened.version}"`,
      randomUUID(),
    );
    expect(await counts(filters)).toEqual({
      active: 0,
      completed: 0,
      overdue: 0,
    });
  });

  it("uses the saved timed instant and recalculates date-only deadlines after a timezone change", async () => {
    const { owner, list } = owners[0];
    await database.pool.query(
      "UPDATE app.users SET timezone = 'Asia/Ho_Chi_Minh' WHERE id = $1",
      [owner],
    );
    const search = "Dashboard boundary";
    const dateOnly = await service.create(owner, {
      title: `${search} date-only`,
      due_date: "2027-03-14",
    });
    const timed = await service.create(owner, {
      title: `${search} timed`,
      list_id: list,
      due_date: "2027-03-14",
      due_time: "17:00",
      due_timezone: "UTC",
    });
    await service.create(owner, { title: `${search} undated` });

    expect(await counts({ search })).toEqual({
      active: 3,
      completed: 0,
      overdue: 0,
    });
    await matchesTaskResults({ search });
    now = "2027-03-14T17:00:00.000Z";
    expect(await counts({ search })).toEqual({
      active: 3,
      completed: 0,
      overdue: 2,
    });
    await matchesTaskResults({ search });
    const params = { search, limit: "1", sort: "created_at", order: "desc" };
    const first = await overduePage(params);
    expect(first.items).toHaveLength(1);
    expect(first.total_count).toBe(2);
    expect(first.next_cursor).toBeTruthy();
    const second = await overduePage({ ...params, cursor: first.next_cursor! });
    expect(second.items).toHaveLength(1);
    expect(second.next_cursor).toBeNull();
    expect(
      new Set([...first.items, ...second.items].map(({ id }) => id)),
    ).toEqual(new Set([dateOnly.id, timed.id]));

    await database.pool.query(
      "UPDATE app.users SET timezone = 'America/New_York' WHERE id = $1",
      [owner],
    );
    expect(await counts({ search })).toEqual({
      active: 3,
      completed: 0,
      overdue: 1,
    });
    await matchesTaskResults({ search });
  });
});
