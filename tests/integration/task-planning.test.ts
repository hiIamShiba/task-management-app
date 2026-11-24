import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  taskCollectionPageSchema,
  type TaskCreate,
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
const fixtureHash = "fixture-only-not-a-real-hash";

describe("M09 planning and discovery against PostgreSQL", () => {
  let database: Awaited<ReturnType<typeof createDisposableDatabase>>;
  let owners: Awaited<ReturnType<typeof seedOwners>>;
  let sessions: Awaited<ReturnType<typeof createSession>>[];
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
    await database.pool.query(
      "UPDATE app.users SET timezone = CASE id WHEN $1 THEN 'Asia/Ho_Chi_Minh' ELSE 'America/New_York' END WHERE id IN ($1, $2)",
      owners.map(({ owner }) => owner),
    );
    sessions = await Promise.all(
      owners.map(({ owner }) =>
        createSession(database.pool, owner, fixtureHash, config.secret),
      ),
    );
    service = createTaskService(database.pool);
  });
  afterAll(async () => await database?.dispose());

  function request(
    params: Record<string, string | undefined>,
    owner: number | null = 0,
  ) {
    const query = new URLSearchParams();
    for (const [name, value] of Object.entries(params)) {
      if (value !== undefined) query.set(name, value);
    }
    return routes.tasks(
      new NextRequest(`${config.origin}/api/v1/tasks?${query}`, {
        headers:
          owner === null
            ? {}
            : { Cookie: `__Host-task_session=${sessions[owner].token}` },
      }),
    );
  }

  async function page(params: Record<string, string>, owner = 0) {
    const response = await request(params, owner);
    expect(response.status).toBe(200);
    return taskCollectionPageSchema.parse(await response.json());
  }

  function create(input: TaskCreate, owner = 0) {
    return service.create(owners[owner].owner, input);
  }

  it("uses the profile's local day boundary across lists and preserves dated Inbox membership", async () => {
    now = "2027-03-14T16:59:59.999Z";
    const [a, b] = owners;
    const inbox = await create({
      title: "Planner today inbox",
      due_date: "2027-03-14",
    });
    const timed = await create({
      title: "Planner today custom",
      list_id: a.list,
      due_date: "2027-03-14",
      due_time: "23:30",
      due_timezone: "America/New_York",
      status: "in_progress",
    });
    const future = await create({
      title: "Planner tomorrow",
      list_id: a.list,
      due_date: "2027-03-15",
    });
    const later = await create({
      title: "Planner later",
      due_date: "2027-03-16",
    });
    const undated = await create({ title: "Planner undated" });
    await create({ title: "Planner past", due_date: "2027-03-13" });
    const done = await create({
      title: "Planner done",
      list_id: a.list,
      due_date: "2027-03-14",
      status: "completed",
    });
    const ny = await create(
      { title: "Planner New York", list_id: b.list, due_date: "2027-03-14" },
      1,
    );

    const search = "Planner";
    const datedInbox = await page({
      view: "inbox",
      search,
      date_from: "2027-03-14",
      date_to: "2027-03-14",
    });
    expect(datedInbox.items.map(({ id }) => id)).toEqual([inbox.id]);
    const trackedInbox = await page({ view: "inbox", search });
    expect(trackedInbox.items.map(({ id }) => id)).toContain(undated.id);
    expect(
      (await page({ view: "today", search })).items.map(({ id }) => id).sort(),
    ).toEqual([inbox.id, timed.id].sort());
    const upcoming = await page({ view: "upcoming", search, sort: "due_date" });
    expect(upcoming.items.map(({ id }) => id)).toEqual([future.id, later.id]);
    expect(
      (await page({ view: "completed", search })).items.map(({ id }) => id),
    ).toEqual([done.id]);
    expect(
      (
        await page({ view: "today", status: "all", list_id: a.list, search })
      ).items.map(({ id }) => id),
    ).toEqual([timed.id]);
    expect(
      (await page({ view: "today", status: "completed", search })).total_count,
    ).toBe(0);
    expect(
      (await request({ view: "today", list_id: b.list, search })).status,
    ).toBe(404);
    expect((await request({ view: "inbox", list_id: a.list })).status).toBe(
      422,
    );
    expect((await request({ view: "today" }, null)).status).toBe(401);
    const first = await page({ view: "today", limit: "1", search });
    expect(first.next_cursor).toBeTruthy();

    now = "2027-03-14T17:00:00.000Z";
    expect(
      (await page({ view: "today", search })).items.map(({ id }) => id),
    ).toEqual([future.id]);
    expect(
      (await page({ view: "upcoming", search })).items.map(({ id }) => id),
    ).toEqual([later.id]);
    expect(
      (await page({ view: "today", search }, 1)).items.map(({ id }) => id),
    ).toEqual([ny.id]);
    expect(
      (await request({ view: "today", search, cursor: first.next_cursor! }))
        .status,
    ).toBe(422);
    expect(
      (await page({ view: "inbox", search })).items.map(({ id }) => id),
    ).toContain(inbox.id);
  });

  it("intersects literal title and description search with status, list, priority and inclusive dates", async () => {
    now = "2027-03-14T17:00:00.000Z";
    const search = "Bản kế hoạch 100%_ 'quote'";
    const due_date = "2027-03-15";
    const list_id = owners[0].list;
    const matching = {
      list_id,
      priority: "urgent",
      status: "in_progress",
      due_date,
    } as const;
    const byTitle = await create({ ...matching, title: search });
    const byDescription = await create({
      ...matching,
      title: "Description match",
      description: search.toUpperCase(),
    });
    await create({ ...matching, title: "Bản kế hoạch 100xx 'quote'" });
    await create({ ...matching, title: search, status: "todo" });
    await create({ ...matching, title: search, priority: "low" });
    await create({ ...matching, title: search, due_date: "2027-03-14" });
    await create({ ...matching, title: search, due_date: null });
    await create({ ...matching, title: search, list_id: owners[0].inbox });
    await create({ ...matching, title: search, list_id: owners[1].list }, 1);

    const result = await page({
      search: `  ${search.toLowerCase()}  `,
      view: "today",
      list_id,
      status: "in_progress",
      priority: "urgent",
      date_from: due_date,
      date_to: due_date,
    });
    expect(result.total_count).toBe(2);
    expect(result.items.map(({ id }) => id).sort()).toEqual(
      [byTitle.id, byDescription.id].sort(),
    );
    expect((await page({ search: "' OR 'literal'" })).total_count).toBe(0);
    for (const invalid of [
      { search: "  " },
      { search: "a".repeat(201) },
      { search: "contains\u0000nul" },
      { date_from: "0000-01-01" },
      { date_from: "2027-03-16", date_to: "2027-03-15" },
      { sort: "title" },
      { order: "sideways" },
      { priority: "critical" },
      { limit: "0" },
      { limit: "101" },
    ]) {
      expect((await request(invalid)).status).toBe(422);
    }
  });

  it("traverses all sort directions with tied microseconds, null deadlines, and signed filters", async () => {
    const { owner, list } = owners[0];
    const search = "Sort fixture";
    const { rows: fixtures } = await database.pool.query<{
      id: string;
      priority: number;
      due: string | null;
      created: string;
    }>(
      `WITH inserted AS (
        INSERT INTO app.tasks (id, user_id, list_id, title, priority, due_date, created_at)
        SELECT gen_random_uuid(), $1, $2, $3 || ' ' || n,
          (ARRAY['low','medium','high','urgent'])[1 + (n % 4)],
          CASE WHEN n % 3 <> 0 THEN '2027-03-15'::date + (n % 5) END,
          '2027-03-14T16:59:50Z'::timestamptz + (n % 3) * INTERVAL '1 microsecond'
        FROM generate_series(1, 105) AS n
        RETURNING id, priority, due_date, created_at
      )
      SELECT id, array_position(ARRAY['low','medium','high','urgent'], priority) AS priority,
        due_date::text AS due, to_char(created_at AT TIME ZONE 'UTC', 'HH24:MI:SS.US') AS created
      FROM inserted`,
      [owner, list, search],
    );
    expect((await page({ search })).items).toHaveLength(50);
    const compare = (a: string | number, b: string | number) =>
      a === b ? 0 : a < b ? -1 : 1;
    for (const sort of ["created_at", "priority", "due_date"] as const) {
      for (const order of ["asc", "desc"] as const) {
        const params = { sort, order, search, status: "all", limit: "13" };
        const expected = fixtures.toSorted((a, b) => {
          if (sort === "due_date" && (a.due === null) !== (b.due === null))
            return a.due === null ? 1 : -1;
          const primary =
            sort === "priority"
              ? compare(a.priority, b.priority)
              : sort === "due_date"
                ? compare(a.due ?? "", b.due ?? "")
                : 0;
          return (
            (order === "asc" ? 1 : -1) *
            (primary || compare(a.created, b.created) || compare(a.id, b.id))
          );
        });
        const first = await page(params);
        expect(first.total_count).toBe(fixtures.length);
        const ids = first.items.map(({ id }) => id);
        let cursor = first.next_cursor;
        while (cursor) {
          const next = await page({ ...params, cursor });
          expect(next.total_count).toBeUndefined();
          ids.push(...next.items.map(({ id }) => id));
          cursor = next.next_cursor;
        }
        expect(ids).toEqual(expected.map(({ id }) => id));
      }
    }
    const limit = "100";
    const first = await page({ search, limit });
    expect(first.items).toHaveLength(100);
    const cursor = first.next_cursor!;
    expect((await page({ search, limit, cursor })).items).toHaveLength(5);
    expect((await request({ search, cursor }, 1)).status).toBe(422);
    const tampered = `${cursor[0] === "A" ? "B" : "A"}${cursor.slice(1)}`;
    expect((await request({ search, cursor: tampered })).status).toBe(422);
    for (const changed of [
      { search: "Different search" },
      { status: "todo" },
      { sort: "priority" },
      { order: "asc" },
      { priority: "low" },
      { date_to: "2027-03-16" },
      { view: "today" },
      { list_id: list },
    ]) {
      expect((await request({ search, cursor, ...changed })).status).toBe(422);
    }
  });
});
