import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as pools from "../../src/server/db/pool.ts";
import { loadTaskWorkspace } from "../../src/server/services/workspace.ts";
import { createResourceHandlers } from "../../src/server/api/resource-handlers.ts";
import { createSession } from "../../src/server/auth/accounts.ts";
import { createAuthHandlers } from "../../src/server/auth/handlers.ts";
import { createListService } from "../../src/server/services/lists.ts";
import { createDisposableDatabase } from "../support/disposable-database.mjs";
import { seedOwners } from "../support/fixtures.ts";

const config = {
  origin: "https://tasks.example.test",
  secret: "界".repeat(16),
  secure: true,
  ipHeader: "x-task-client-ip",
};
const fixtureHash = "fixture-only-not-a-real-hash";
type Session = Awaited<ReturnType<typeof createSession>>;

describe("M06 task and list routes against PostgreSQL", () => {
  let database: Awaited<ReturnType<typeof createDisposableDatabase>>;
  let a: Awaited<ReturnType<typeof seedOwners>>[number];
  let b: typeof a;
  let session: Session;
  let otherSession: Session;
  const routes = createResourceHandlers(
    async () => database.pool,
    () => config,
  );

  beforeAll(async () => {
    database = await createDisposableDatabase(process.env);
    [a, b] = await seedOwners(database.pool);
    [session, otherSession] = await Promise.all([
      createSession(database.pool, a.owner, fixtureHash, config.secret),
      createSession(database.pool, b.owner, fixtureHash, config.secret),
    ]);
  });
  afterAll(async () => {
    await database?.dispose();
  });

  function call(
    method: "GET" | "POST" | "PATCH" | "DELETE",
    path: string,
    options: {
      session?: Session | null;
      body?: unknown;
      version?: string | null;
      origin?: string;
      csrf?: string;
    } = {},
  ) {
    const current = options.session === undefined ? session : options.session;
    const [collection, id] = path.split("?")[0].split("/");
    const headers = new Headers({ Origin: options.origin ?? config.origin });
    if (current) {
      headers.set("Cookie", `__Host-task_session=${current.token}`);
      headers.set("X-CSRF-Token", options.csrf ?? current.csrf);
    }
    if (options.body !== undefined)
      headers.set("Content-Type", "application/json");
    if (options.version) headers.set("If-Match", options.version);
    const request = new NextRequest(`${config.origin}/api/v1/${path}`, {
      method,
      headers,
      body: options.body === undefined ? null : JSON.stringify(options.body),
    });
    if (id) {
      const context = { params: Promise.resolve({ id }) };
      const handlers =
        collection === "lists"
          ? {
              GET: routes.list,
              PATCH: routes.renameList,
              DELETE: routes.deleteList,
            }
          : {
              GET: routes.task,
              PATCH: routes.editTask,
              DELETE: routes.deleteTask,
            };
      if (method === "POST") throw new Error("Unexpected item method");
      return handlers[method](request, context);
    }
    const handlers =
      collection === "lists"
        ? { GET: routes.lists, POST: routes.createList }
        : { GET: routes.tasks, POST: routes.createTask };
    if (method === "PATCH" || method === "DELETE")
      throw new Error("Unexpected collection method");
    return handlers[method](request);
  }

  it("authenticates every route and denies foreign Origin or CSRF on every write", async () => {
    const publicReads = [
      "lists",
      `lists/${a.list}`,
      "tasks",
      `tasks/${a.parent}`,
    ];
    const writes = [
      ["POST", "lists", { name: "Unauthorized" }],
      ["POST", "tasks", { title: "Unauthorized" }],
      ["PATCH", `lists/${a.list}`, { name: "Unauthorized" }],
      ["PATCH", `tasks/${a.parent}`, { title: "Unauthorized" }],
      ["DELETE", `lists/${a.list}`, undefined],
      ["DELETE", `tasks/${a.parent}`, undefined],
    ] as const;
    for (const path of publicReads)
      expect((await call("GET", path, { session: null })).status).toBe(401);
    for (const [method, path, body] of writes) {
      expect((await call(method, path, { session: null, body })).status).toBe(
        401,
      );
      expect(
        (
          await call(method, path, {
            origin: "https://other.example.test",
            body,
          })
        ).status,
      ).toBe(403);
      expect(
        (await call(method, path, { csrf: otherSession.csrf, body })).status,
      ).toBe(403);
    }
  });

  it("reports foreign and missing workspace resources identically", async () => {
    const pool = vi.spyOn(pools, "getPool").mockResolvedValue(database.pool);
    try {
      for (const [kind, foreign] of [
        ["tasks", b.child],
        ["lists", b.list],
      ] as const) {
        for (const id of [foreign, randomUUID()]) {
          await expect(
            loadTaskWorkspace(a.owner, kind, id, {}),
          ).rejects.toMatchObject({ code: "NOT_FOUND" });
        }
      }
    } finally {
      pool.mockRestore();
    }
  });

  it("hides each foreign resource and refuses foreign task destinations", async () => {
    for (const [collection, foreign, body] of [
      ["lists", b.list, { name: "Hidden" }],
      ["tasks", b.child, { title: "Hidden" }],
    ] as const) {
      for (const method of ["GET", "PATCH", "DELETE"] as const) {
        for (const id of [foreign, randomUUID()]) {
          const result = await call(method, `${collection}/${id}`, {
            body: method === "PATCH" ? body : undefined,
          });
          expect(result.status).toBe(404);
          expect((await result.json()).error.code).toBe("NOT_FOUND");
        }
      }
    }
    expect((await call("GET", `tasks?list_id=${b.list}`)).status).toBe(404);
    expect(
      (await call("POST", "tasks", { body: { title: "New", list_id: b.list } }))
        .status,
    ).toBe(404);
    const task = await call("GET", `tasks/${a.parent}`);
    expect(
      (
        await call("PATCH", `tasks/${a.parent}`, {
          body: { list_id: b.list },
          version: task.headers.get("etag"),
        })
      ).status,
    ).toBe(404);
    const lists = await (await call("GET", "lists")).json();
    expect(lists.items.map((item: { id: string }) => item.id)).toEqual([
      a.inbox,
      a.list,
    ]);
  });

  it("validates strictly and stores trimmed title-only defaults in Inbox", async () => {
    for (const body of [
      { title: " \t " },
      { title: "🧾".repeat(201) },
      { title: "Title", description: "a".repeat(10_001) },
      { title: "Title", user_id: b.owner },
      { title: "Title", completed_at: null },
      { title: "Title", due_date: null, due_time: "10:30" },
      { title: "Title", parent_task_id: a.child },
      { title: "Title\0" },
      { title: "Title", description: "\uD800" },
    ])
      expect((await call("POST", "tasks", { body })).status).toBe(422);

    const title = `<b>${"🧾".repeat(193)}</b>`;
    const created = await call("POST", "tasks", {
      body: { title: `  ${title}\t` },
    });
    expect(created.status).toBe(201);
    expect(created.headers.get("etag")).toBe('"1"');
    const task = await created.json();
    expect(task).toMatchObject({
      title,
      priority: "medium",
      status: "todo",
      description: null,
      list_id: a.inbox,
      completed_at: null,
      due_date: null,
    });
    expect(task).not.toHaveProperty("user_id");
    expect(
      (await (await call("GET", "tasks?view=inbox")).json()).items,
    ).toContainEqual(task);
    await database.pool.query(
      "UPDATE app.tasks SET due_date = '2026-11-22' WHERE id = $1",
      [task.id],
    );
    expect(
      (await (await call("GET", "tasks?view=inbox")).json()).items,
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: task.id, due_date: "2026-11-22" }),
      ]),
    );
  });

  it("updates only writable fields, checks version, moves tasks, and reopens consistently", async () => {
    const createdList = await call("POST", "lists", {
      body: { name: "Destination" },
    });
    expect(createdList.status).toBe(201);
    const { id: destination } = await createdList.json();
    const created = await call("POST", "tasks", {
      body: { title: "Original", description: "Notes" },
    });
    const { id } = await created.json();
    const path = `tasks/${id}`;
    for (const [version, status] of [
      [null, 428],
      ['W/"1"', 422],
      ['"900"', 409],
    ] as const) {
      expect(
        (await call("PATCH", path, { body: { title: "Changed" }, version }))
          .status,
      ).toBe(status);
    }
    expect(
      (await call("PATCH", path, { body: {}, version: '"1"' })).status,
    ).toBe(422);
    const edited = await call("PATCH", path, {
      body: {
        title: "Updated",
        description: null,
        priority: "urgent",
        status: "completed",
        list_id: destination.toUpperCase(),
      },
      version: '"1"',
    });
    expect(edited.status).toBe(200);
    expect(await edited.json()).toMatchObject({
      title: "Updated",
      description: null,
      priority: "urgent",
      list_id: destination,
      status: "completed",
      completed_at: expect.any(String),
    });
    expect(
      (await (await call("GET", `tasks?list_id=${destination}`)).json()).items,
    ).toHaveLength(0);
    expect(
      (
        await (
          await call("GET", `tasks?list_id=${destination}&status=completed`)
        ).json()
      ).items,
    ).toHaveLength(1);
    expect((await call("DELETE", path, { version: '"1"' })).status).toBe(409);
    const reopened = await call("PATCH", path, {
      version: edited.headers.get("etag"),
      body: { status: "todo" },
    });
    expect(await reopened.json()).toMatchObject({
      title: "Updated",
      priority: "urgent",
      status: "todo",
      completed_at: null,
      list_id: destination,
    });
    expect(
      (await call("DELETE", path, { version: reopened.headers.get("etag") }))
        .status,
    ).toBe(204);
    expect((await call("GET", path)).status).toBe(404);
  });

  it("reads, renames and protects lists, including direct runtime Inbox deletion", async () => {
    const protectedList = await call("GET", `lists/${a.inbox}`);
    expect((await protectedList.json()).is_system).toBe(true);
    for (const method of ["PATCH", "DELETE"] as const) {
      const result = await call(method, `lists/${a.inbox}`, {
        version: protectedList.headers.get("etag"),
        body: method === "PATCH" ? { name: "Hidden" } : undefined,
      });
      expect(result.status).toBe(409);
      expect((await result.json()).error.code).toBe("SYSTEM_LIST_PROTECTED");
    }
    await expect(
      database.pool.query("DELETE FROM app.task_lists WHERE id = $1", [
        a.inbox,
      ]),
    ).rejects.toMatchObject({ code: "23514" });
    const created = await call("POST", "lists", {
      body: { name: "  Weekend " },
    });
    const list = await created.json();
    expect(list).toMatchObject({
      name: "Weekend",
      is_system: false,
      task_count: 0,
    });
    const result = await call("PATCH", `lists/${list.id}`, {
      version: created.headers.get("etag"),
      body: { name: "Personal" },
    });
    expect(await result.json()).toMatchObject({ name: "Personal", version: 2 });
    expect((await call("DELETE", `lists/${list.id}`)).status).toBe(428);
  });

  it("counts descendants and requires fresh confirmation after membership changes", async () => {
    const listPath = `lists/${a.list}`;
    const taskPath = `tasks/${a.parent}`;
    const [originalList, originalTask] = await Promise.all([
      call("GET", listPath),
      call("GET", taskPath),
    ]);
    expect(await originalList.json()).toMatchObject({ task_count: 3 });
    expect(await originalTask.json()).toMatchObject({ task_count: 3 });
    const newcomer = randomUUID();
    await database.pool.query(
      "INSERT INTO app.tasks (id, user_id, list_id, parent_task_id, title) VALUES ($1, $2, $3, $4, 'Nested')",
      [newcomer, a.owner, a.list, a.grandchild],
    );
    expect(
      (
        await call("DELETE", listPath, {
          version: originalList.headers.get("etag"),
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await call("DELETE", taskPath, {
          version: originalTask.headers.get("etag"),
        })
      ).status,
    ).toBe(409);
    const confirmed = await call("GET", taskPath);
    expect(await confirmed.json()).toMatchObject({ task_count: 4 });
    const results = await Promise.all([
      call("DELETE", taskPath, { version: confirmed.headers.get("etag") }),
      call("DELETE", taskPath, { version: confirmed.headers.get("etag") }),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual([204, 404]);
    expect((await call("GET", `tasks/${newcomer}`)).status).toBe(404);
    expect(await (await call("GET", listPath)).json()).toMatchObject({
      task_count: 0,
    });
  });

  it("moves existing descendants together and preserves prior dates", async () => {
    const created = await call("POST", "lists", {
      session: otherSession,
      body: { name: "Moved tasks" },
    });
    const { id: target } = await created.json();
    const {
      rows: [{ version }],
    } = await database.pool.query(
      "UPDATE app.tasks SET due_date = '2026-11-23' WHERE id = $1 RETURNING version",
      [b.parent],
    );
    const moved = await call("PATCH", `tasks/${b.parent}`, {
      session: otherSession,
      body: { list_id: target, status: "completed" },
      version: `"${version}"`,
    });
    expect(moved.status).toBe(200);
    const task = await moved.json();
    expect(task.due_date).toBe("2026-11-23");
    const { items } = await (
      await call("GET", `tasks?list_id=${target}&status=completed`, {
        session: otherSession,
      })
    ).json();
    expect(items).toHaveLength(3);
    expect(
      items.every(
        (item: { completed_at: string }) =>
          item.completed_at === task.completed_at,
      ),
    ).toBe(true);
  });

  it("rolls back the cascade and cancellation work if the deletion audit fails", async () => {
    const created = await call("POST", "lists", { body: { name: "Rollback" } });
    const { id } = await created.json();
    const createdTask = await call("POST", "tasks", {
      body: { title: "Preserved", list_id: id },
    });
    const task = await createdTask.json();
    const before = await call("GET", `lists/${id}`);
    const migration = new pg.Client({
      connectionString: database.migrationUrl,
    });
    const cancellation = createListService(
      database.pool,
      undefined,
      async (client, owner, resource) => {
        expect(resource).toEqual({ kind: "list", id });
        await client.query(
          "UPDATE app.tasks SET title = 'Changed during cancellation' WHERE user_id = $1 AND list_id = $2",
          [owner, id],
        );
      },
    );
    await migration.connect();
    try {
      await migration.query(
        "REVOKE INSERT ON app.audit_events FROM task_app_runtime",
      );
      await expect(
        cancellation.delete(
          a.owner,
          id,
          before.headers.get("etag"),
          randomUUID(),
        ),
      ).rejects.toMatchObject({ code: "42501" });
    } finally {
      await migration.query(
        "GRANT INSERT ON app.audit_events TO task_app_runtime",
      );
      await migration.end();
    }
    expect(await (await call("GET", `lists/${id}`)).json()).toMatchObject({
      task_count: 1,
    });
    expect(await (await call("GET", `tasks/${task.id}`)).json()).toMatchObject({
      task: { title: "Preserved" },
    });
    const removed = await call("DELETE", `lists/${id}`, {
      version: before.headers.get("etag"),
    });
    expect(removed.status).toBe(204);
    expect((await call("GET", `tasks/${task.id}`)).status).toBe(404);
    const audit = await database.pool.query(
      "SELECT event_code, resource_type FROM app.audit_events WHERE request_id = $1",
      [removed.headers.get("x-request-id")],
    );
    expect(audit.rows).toEqual([
      { event_code: "LIST_DELETED", resource_type: "list" },
    ]);
  });

  it("continues a workspace page through the API until the cursor key rotates", async () => {
    const list = await (
      await call("POST", "lists", { body: { name: "Workspace pagination" } })
    ).json();
    const seeded = await database.pool.query<{ id: string }>(
      "INSERT INTO app.tasks (id,user_id,list_id,title) SELECT gen_random_uuid(),$1,$2,'Task ' || n FROM generate_series(1,53) n RETURNING id",
      [a.owner, list.id],
    );
    const pool = vi.spyOn(pools, "getPool").mockResolvedValue(database.pool);
    try {
      const { page } = await loadTaskWorkspace(a.owner, "lists", list.id, {});
      expect(page).not.toBeNull();
      if (!page) throw new Error("Workspace failed to load its first page");
      expect(page.items).toHaveLength(50);
      expect(page.next_cursor).toBeTruthy();
      const path = `tasks?list_id=${list.id}&cursor=${page.next_cursor}`;
      const next = await call("GET", path);
      expect(next.status).toBe(200);
      const rest = await next.json();
      expect(rest.next_cursor).toBeNull();
      expect(
        [...page.items, ...rest.items].map((task) => task.id).sort(),
      ).toEqual(seeded.rows.map((row) => row.id).sort());
      vi.stubEnv("CURSOR_SECRET", randomUUID());
      expect((await call("GET", path)).status).toBe(422);
    } finally {
      vi.unstubAllEnvs();
      pool.mockRestore();
    }
  });

  it("creates, edits and clears deadlines atomically through the task routes", async () => {
    const created = await call("POST", "tasks", {
      body: {
        title: "Wall time",
        due_date: "2027-03-14",
        due_time: "02:30",
        due_timezone: "america/new_york",
      },
    });
    expect(created.status).toBe(201);
    const task = await created.json();
    expect(task).toMatchObject({
      list_id: a.inbox,
      due_time: "02:30",
      due_timezone: "America/New_York",
      due_at_utc: "2027-03-14T07:00:00.000Z",
      due_boundary_utc: "2027-03-14T07:00:00.000Z",
    });
    const path = `tasks/${task.id}`;
    for (const body of [
      { due_date: null, due_time: "09:10", title: "Invalid edit" },
      { due_date: "2027-02-29" },
      { due_date: "0000-01-01" },
      { due_time: "24:00" },
      { due_timezone: "+07:00" },
      { due_at_utc: null },
      { scheduled_due_boundary_utc: null },
    ])
      expect((await call("PATCH", path, { version: '"1"', body })).status).toBe(
        422,
      );
    expect((await (await call("GET", path)).json()).task).toEqual(task);
    const dateOnly = await call("PATCH", path, {
      version: '"1"',
      body: { due_time: null },
    });
    expect(await dateOnly.json()).toMatchObject({
      due_date: "2027-03-14",
      due_time: null,
      due_timezone: null,
      due_at_utc: null,
      due_boundary_utc: "2027-03-14T17:00:00.000Z",
    });
    const timed = await call("PATCH", path, {
      version: dateOnly.headers.get("etag"),
      body: { due_time: "09:15" },
    });
    expect(await timed.json()).toMatchObject({
      due_timezone: "Asia/Ho_Chi_Minh",
      due_at_utc: "2027-03-14T02:15:00.000Z",
    });
    const cleared = await call("PATCH", path, {
      version: timed.headers.get("etag"),
      body: { due_date: null },
    });
    expect(await cleared.json()).toMatchObject({
      due_date: null,
      due_time: null,
      due_timezone: null,
      due_at_utc: null,
      due_boundary_utc: null,
    });
    expect(
      (
        await database.pool.query(
          "SELECT schedule_revision FROM app.tasks WHERE id=$1",
          [task.id],
        )
      ).rows[0].schedule_revision,
    ).toBe(4);
  });

  it("replans standalone dates and the digest on a profile zone change and preserves occurrence calendars", async () => {
    const create = async (extra: object) => {
      const result = await call("POST", "tasks", {
        body: { title: "Timezone test", due_date: "2027-03-14", ...extra },
      });
      expect(result.status).toBe(201);
      return result.json();
    };
    const dated = await create({});
    const timed = await create({ due_time: "08:00" });
    const {
      rows: [occurrence],
    } = await database.pool.query(
      `INSERT INTO app.tasks(id, user_id, list_id, title, due_date, scheduled_local_date, scheduled_due_boundary_utc, scheduled_timezone)
       VALUES(gen_random_uuid(), $1, $2, 'Occurrence', '2027-03-14', '2027-03-13', '2027-03-14T05:00Z', 'America/New_York') RETURNING id`,
      [a.owner, a.inbox],
    );
    const details = async (id: string) =>
      (await (await call("GET", `tasks/${id}`)).json()).task;
    const before = await details(occurrence.id);
    expect(before.due_boundary_utc).toBe("2027-03-15T04:00:00.000Z");
    await expect(
      database.pool.query(
        "UPDATE app.tasks SET scheduled_local_date = due_date WHERE id=$1",
        [occurrence.id],
      ),
    ).rejects.toMatchObject({ code: "23514" });
    const auth = createAuthHandlers(
      async () => database.pool,
      () => config,
    );
    const changeZone = (version: number) =>
      auth.patchMe(
        new NextRequest(`${config.origin}/api/v1/me`, {
          method: "PATCH",
          headers: {
            Origin: config.origin,
            Cookie: `__Host-task_session=${session.token}`,
            "X-CSRF-Token": session.csrf,
            "If-Match": `"${version}"`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ timezone: "America/New_York" }),
        }),
      );
    expect((await changeZone(session.user.version)).status).toBe(200);
    expect(await details(dated.id)).toMatchObject({
      due_at_utc: null,
      due_boundary_utc: "2027-03-15T04:00:00.000Z",
      version: dated.version + 1,
    });
    expect(await details(timed.id)).toEqual(timed);
    expect(await details(occurrence.id)).toEqual(before);
    expect(
      (
        await call("PATCH", `tasks/${dated.id}`, {
          version: '"1"',
          body: { due_time: "10:00" },
        })
      ).status,
    ).toBe(409);
    expect((await changeZone(session.user.version + 1)).status).toBe(200);
    expect(
      (
        await database.pool.query(
          "SELECT schedule_revision FROM app.notification_preferences WHERE user_id=$1",
          [a.owner],
        )
      ).rows[0].schedule_revision,
    ).toBe(2);
    expect(
      (
        await database.pool.query(
          "SELECT schedule_revision FROM app.tasks WHERE id=$1",
          [dated.id],
        )
      ).rows[0].schedule_revision,
    ).toBe(2);
  });

  it("pages using a precise and stable cursor bound to owner and filters", async () => {
    const list = await (
      await call("POST", "lists", { body: { name: "Pagination" } })
    ).json();
    const ids = [randomUUID(), randomUUID(), randomUUID()];
    for (const [index, id] of ids.entries()) {
      await database.pool.query(
        "INSERT INTO app.tasks (id, user_id, list_id, title, created_at) VALUES ($1, $2, $3, 'Page', $4)",
        [id, a.owner, list.id, `2026-11-19T00:00:00.00000${index}Z`],
      );
    }
    const path = `tasks?list_id=${list.id}&limit=1`;
    let cursor: string | null = null;
    for (const id of ids.toReversed()) {
      const result = await call(
        "GET",
        cursor ? `${path}&cursor=${cursor}` : path,
      );
      expect(result.status).toBe(200);
      const page = await result.json();
      expect(page.items.map((item: { id: string }) => item.id)).toEqual([id]);
      cursor = page.next_cursor;
      if (!cursor) continue;
      expect(
        (await call("GET", `tasks?status=all&cursor=${cursor}`)).status,
      ).toBe(422);
      expect(
        (
          await call("GET", `tasks?view=inbox&cursor=${cursor}`, {
            session: otherSession,
          })
        ).status,
      ).toBe(422);
    }
    expect(cursor).toBeNull();
    expect((await call("GET", `${path}&limit=2`)).status).toBe(422);
  });
});
