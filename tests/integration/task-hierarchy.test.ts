import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  taskCollectionPageSchema,
  taskDetailsSchema,
  taskSchema,
} from "../../src/contracts/resources.ts";
import { createResourceHandlers } from "../../src/server/api/resource-handlers.ts";
import { createSession } from "../../src/server/auth/accounts.ts";
import { withOwnerTransaction } from "../../src/server/db/transaction.ts";
import { createListService } from "../../src/server/services/lists.ts";
import type { CancelResourceWork } from "../../src/server/services/resource-deletion.ts";
import { createTaskService } from "../../src/server/services/tasks.ts";
import { createDisposableDatabase } from "../support/disposable-database.mjs";
import { seedOwners } from "../support/fixtures.ts";

const config = {
  origin: "https://tasks.example.test",
  secret: "界".repeat(16),
  secure: true,
  ipHeader: "x-task-client-ip",
};

describe("M08 task hierarchy against PostgreSQL", () => {
  let database: Awaited<ReturnType<typeof createDisposableDatabase>>;
  let owner: Awaited<ReturnType<typeof seedOwners>>[number];
  let other: typeof owner;
  let session: Awaited<ReturnType<typeof createSession>>;
  let tasks: ReturnType<typeof createTaskService>;
  let lists: ReturnType<typeof createListService>;
  const routes = createResourceHandlers(
    async () => database.pool,
    () => config,
  );

  beforeAll(async () => {
    database = await createDisposableDatabase(process.env);
    [owner, other] = await seedOwners(database.pool);
    session = await createSession(
      database.pool,
      owner.owner,
      "fixture-only-not-a-real-hash",
      config.secret,
    );
    tasks = createTaskService(database.pool);
    lists = createListService(database.pool);
  });
  afterAll(async () => await database?.dispose());

  function call(
    method: "GET" | "POST" | "PATCH" | "DELETE",
    id: string,
    options: {
      body?: unknown;
      version?: number;
      query?: string;
      signedIn?: boolean;
      csrf?: string;
    } = {},
  ) {
    const path = `/api/v1/tasks/${id}${method === "POST" ? "/subtasks" : ""}`;
    const request = new NextRequest(
      `${config.origin}${path}${options.query ?? ""}`,
      {
        method,
        headers: {
          Origin: config.origin,
          ...(options.signedIn === false
            ? {}
            : { Cookie: `__Host-task_session=${session.token}` }),
          "X-CSRF-Token": options.csrf ?? session.csrf,
          ...(options.version === undefined
            ? {}
            : { "If-Match": `"${options.version}"` }),
          ...(options.body === undefined
            ? {}
            : { "Content-Type": "application/json" }),
        },
        body:
          options.body === undefined ? undefined : JSON.stringify(options.body),
      },
    );
    const handlers = {
      GET: routes.task,
      POST: routes.createSubtask,
      PATCH: routes.editTask,
      DELETE: routes.deleteTask,
    };
    return handlers[method](request, { params: Promise.resolve({ id }) });
  }

  const rootTask = (title: string, list_id?: string) =>
    tasks.create(owner.owner, { title, list_id });
  const childTask = (parentId: string, title: string) =>
    tasks.createSubtask(owner.owner, parentId, { title });
  const read = (id: string) => tasks.read(owner.owner, id);
  const etag = (version: number) => `"${version}"`;

  it("creates, edits and deletes nested children with inherited ownership and list", async () => {
    const parent = await rootTask("Nested root", owner.list);
    expect(
      (
        await call("POST", parent.id, {
          signedIn: false,
          body: { title: "Child" },
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await call("POST", parent.id, {
          csrf: "incorrect",
          body: { title: "Child" },
        })
      ).status,
    ).toBe(403);
    for (const id of [randomUUID(), other.parent])
      expect(
        (await call("POST", id, { body: { title: "Child" } })).status,
      ).toBe(404);
    for (const field of [
      "list_id",
      "parent_task_id",
      "user_id",
      "series_id",
      "recurrence",
      "status",
    ])
      expect(
        (
          await call("POST", parent.id, {
            body: { title: "Child", [field]: randomUUID() },
          })
        ).status,
      ).toBe(422);

    const created = await call("POST", parent.id, {
      body: { title: "  Child  " },
    });
    expect(created.status).toBe(201);
    expect(created.headers.get("etag")).toBe('"1"');
    const child = taskSchema.parse(await created.json());
    expect(child).toMatchObject({
      title: "Child",
      list_id: owner.list,
      parent_task_id: parent.id,
      priority: "medium",
      status: "todo",
    });
    const grandchild = await childTask(child.id, "Grandchild");
    const childVersion = (await read(child.id)).version;
    const edited = await call("PATCH", child.id, {
      version: childVersion,
      body: { title: "Edited child" },
    });
    expect(edited.status).toBe(200);
    expect(await edited.json()).toMatchObject({
      title: "Edited child",
      parent_task_id: parent.id,
    });
    const parentDetails = await tasks.details(owner.owner, parent.id);
    expect(parentDetails.task_count).toBe(3);
    expect(parentDetails.subtasks.items.map(({ id }) => id)).toEqual([
      child.id,
    ]);

    const cancelled: string[] = [];
    const deleting = createTaskService(
      database.pool,
      undefined,
      async (_, id, resource, reason) => {
        expect(id).toBe(owner.owner);
        expect(reason).toBe("delete");
        cancelled.push(resource.id);
      },
    );
    await deleting.delete(
      owner.owner,
      child.id,
      edited.headers.get("etag"),
      randomUUID(),
    );
    expect(cancelled.sort()).toEqual([child.id, grandchild.id].sort());
    expect((await call("GET", grandchild.id)).status).toBe(404);
    expect((await tasks.details(owner.owner, parent.id)).task_count).toBe(1);
    expect(
      (await call("DELETE", parent.id, { version: parentDetails.task.version }))
        .status,
    ).toBe(409);
  });

  it("uses bounded, parent- and owner-bound cursor pages for direct children", async () => {
    const parent = await rootTask("Large tree");
    const secondParent = await rootTask("Other tree");
    await withOwnerTransaction(database.pool, owner.owner, (client) =>
      client.query(
        `INSERT INTO app.tasks (id, user_id, list_id, parent_task_id, title, created_at)
         SELECT gen_random_uuid(), $1, $2, $3, 'Child ' || i,
                '2026-11-20T00:00:00Z'::timestamptz + (i % 2) * interval '1 microsecond'
         FROM generate_series(1, 106) AS i`,
        [owner.owner, parent.list_id, parent.id],
      ),
    );
    const response = await call("GET", parent.id);
    expect(response.status).toBe(200);
    const first = taskDetailsSchema.parse(await response.json());
    expect(first.task_count).toBe(107);
    expect(first.subtasks.items).toHaveLength(50);
    const query =
      "?limit=50&subtask_cursor=" +
      encodeURIComponent(first.subtasks.next_cursor!);
    const second = taskDetailsSchema.parse(
      await (await call("GET", parent.id, { query })).json(),
    );
    const third = await tasks.details(owner.owner, parent.id, {
      limit: 100,
      subtask_cursor: second.subtasks.next_cursor!,
    });
    expect(second.subtasks.items).toHaveLength(50);
    expect(third.subtasks.items).toHaveLength(6);
    expect(third.subtasks.next_cursor).toBeNull();
    expect(
      new Set(
        [first, second, third].flatMap((page) =>
          page.subtasks.items.map(({ id }) => id),
        ),
      ).size,
    ).toBe(106);
    expect((await call("GET", secondParent.id, { query })).status).toBe(422);
    expect((await call("GET", other.parent, { query })).status).toBe(404);
    for (const invalid of [
      "?limit=101",
      "?limit=2&limit=3",
      "?subtask_cursor=invalid",
    ])
      expect((await call("GET", parent.id, { query: invalid })).status).toBe(
        422,
      );
  });

  it("returns opt-in parent titles for each flat page, including filtered-out parents", async () => {
    const parent = await rootTask("Flat hierarchy parent", owner.list);
    const child = await childTask(parent.id, "Flat hierarchy child");
    const grandchild = await childTask(child.id, "Flat hierarchy grandchild");
    const url = new URL("/api/v1/tasks", config.origin);
    url.searchParams.set("list_id", owner.list);
    url.searchParams.set("search", "Flat hierarchy");
    url.searchParams.set("limit", "1");
    async function collection() {
      const response = await routes.tasks(
        new NextRequest(url, {
          headers: { Cookie: `__Host-task_session=${session.token}` },
        }),
      );
      expect(response.status).toBe(200);
      return taskCollectionPageSchema.parse(await response.json());
    }
    const original = await collection();
    expect(original.total_count).toBe(3);
    expect(original).not.toHaveProperty("parent_titles");
    expect(original.items[0]).toEqual(grandchild);

    url.searchParams.set("include_parent_titles", "true");
    const first = await collection();
    expect(first).toEqual({
      ...original,
      parent_titles: { [child.id]: child.title },
    });
    url.searchParams.set("cursor", first.next_cursor!);
    const second = await collection();
    expect(second.items.map(({ id }) => id)).toEqual([child.id]);
    expect(second.parent_titles).toEqual({ [parent.id]: parent.title });
    expect(second).not.toHaveProperty("total_count");
    url.searchParams.set("cursor", second.next_cursor!);
    const third = await collection();
    expect(third.items.map(({ id }) => id)).toEqual([parent.id]);
    expect(third.parent_titles).toEqual({});

    url.searchParams.delete("cursor");
    url.searchParams.set("search", grandchild.title);
    expect(await collection()).toEqual({
      items: [grandchild],
      next_cursor: null,
      total_count: 1,
      parent_titles: { [child.id]: child.title },
    });
  });

  it("completes all unfinished descendants with one timestamp and reopens only the selected task", async () => {
    const root = await tasks.create(owner.owner, {
      title: "Finish subtree",
      description: "Keep the launch context",
      list_id: owner.list,
      due_date: "2026-11-21",
      due_time: "09:00",
    });
    const child = await childTask(root.id, "Child");
    const grandchild = await childTask(child.id, "Grandchild");
    const sibling = await childTask(root.id, "Sibling");
    const alreadyDone = await childTask(root.id, "Already done");
    const otherBranch = await childTask(owner.parent, "Independent child");
    const ancestor = await read(owner.parent);
    const done = await call("PATCH", otherBranch.id, {
      version: otherBranch.version,
      body: { status: "completed" },
    });
    expect(done.status).toBe(200);
    expect(await read(owner.parent)).toEqual(ancestor);
    await call("PATCH", alreadyDone.id, {
      version: alreadyDone.version,
      body: { status: "completed" },
    });
    const before = await read(alreadyDone.id);
    const ids = [root.id, child.id, grandchild.id, sibling.id];
    const cancelled: string[] = [];
    const service = createTaskService(
      database.pool,
      undefined,
      async (_, id, resource, reason) => {
        expect(id).toBe(owner.owner);
        expect(reason).toBe("complete");
        cancelled.push(resource.id);
      },
    );
    const current = await read(root.id);
    expect(
      (await call("PATCH", root.id, { body: { status: "completed" } })).status,
    ).toBe(428);
    const complete = await service.edit(
      owner.owner,
      root.id,
      { status: "completed" },
      etag(current.version),
      randomUUID(),
    );
    expect(complete.completed_at).not.toBeNull();
    expect(cancelled).toEqual([...ids].sort());
    for (const id of ids)
      expect(await read(id)).toMatchObject({
        status: "completed",
        completed_at: complete.completed_at,
      });
    expect(await read(alreadyDone.id)).toEqual(before);
    const repeated = await service.edit(
      owner.owner,
      root.id,
      { status: "completed" },
      etag(complete.version),
      randomUUID(),
    );
    expect(repeated.completed_at).toBe(complete.completed_at);
    expect(cancelled).toEqual([...ids].sort());
    expect(
      (
        await call("PATCH", root.id, {
          version: current.version,
          body: { status: "todo" },
        })
      ).status,
    ).toBe(409);
    const reopened = await call("PATCH", root.id, {
      version: repeated.version,
      body: { status: "in_progress" },
    });
    expect(await reopened.json()).toMatchObject({
      status: "in_progress",
      completed_at: null,
      title: root.title,
      description: root.description,
      list_id: root.list_id,
      due_date: root.due_date,
      due_time: root.due_time,
      due_at_utc: root.due_at_utc,
    });
    for (const id of ids.slice(1))
      expect(await read(id)).toMatchObject({
        status: "completed",
        completed_at: complete.completed_at,
      });
  });

  it("rolls back a combined completion and move when descendant cancellation fails", async () => {
    const parent = await rootTask("Rollback root", owner.list);
    const child = await childTask(parent.id, "Rollback child");
    const current = await read(parent.id);
    const before = await Promise.all([
      lists.read(owner.owner, owner.list),
      lists.read(owner.owner, owner.inbox),
    ]);
    const cancel = vi.fn<CancelResourceWork>(async (client, id, resource) => {
      await client.query(
        "UPDATE app.tasks SET title = 'Cancelled' WHERE user_id = $1 AND id = $2",
        [id, resource.id],
      );
      if (cancel.mock.calls.length === 2)
        throw new Error("Injected cancellation failure");
    });
    const service = createTaskService(database.pool, undefined, cancel);
    await expect(
      service.edit(
        owner.owner,
        parent.id,
        { list_id: owner.inbox, status: "completed" },
        etag(current.version),
        randomUUID(),
      ),
    ).rejects.toThrow("Injected cancellation failure");
    expect(cancel).toHaveBeenCalledTimes(2);
    expect(await read(parent.id)).toEqual(current);
    expect(await read(child.id)).toEqual(child);
    expect(
      await Promise.all([
        lists.read(owner.owner, owner.list),
        lists.read(owner.owner, owner.inbox),
      ]),
    ).toEqual(before);
  });

  it("rejects invalid parent edges and serializes concurrent cycle and move mutations", async () => {
    const parent = await rootTask("Race root", owner.list);
    const peer = await rootTask("Race peer", owner.list);
    const child = await childTask(parent.id, "Race child");
    const listPeer = await rootTask("Different list", owner.inbox);
    const current = await read(parent.id);
    for (const [target, status] of [
      [parent.id, 422],
      [child.id, 422],
      [listPeer.id, 422],
      [other.parent, 404],
    ] as const)
      expect(
        (
          await call("PATCH", parent.id, {
            version: current.version,
            body: { parent_task_id: target },
          })
        ).status,
      ).toBe(status);
    expect(
      (
        await call("PATCH", child.id, {
          version: child.version,
          body: { list_id: owner.inbox },
        })
      ).status,
    ).toBe(422);

    const runConcurrently = async (start: () => Promise<Response>[]) => {
      let writes: Promise<Response>[] = [];
      await withOwnerTransaction(database.pool, owner.owner, async () => {
        writes = start();
        await vi.waitFor(async () => {
          const {
            rows: [waiting],
          } = await database.pool.query(
            `SELECT count(*)::int AS count FROM pg_stat_activity
             WHERE datname = current_database() AND wait_event = 'advisory'`,
          );
          expect(waiting.count).toBe(2);
        });
      });
      return Promise.all(writes);
    };
    const outcomes = await runConcurrently(() => [
      call("PATCH", parent.id, {
        version: current.version,
        body: { parent_task_id: peer.id },
      }),
      call("PATCH", peer.id, {
        version: peer.version,
        body: { parent_task_id: parent.id },
      }),
    ]);
    expect(outcomes.map(({ status }) => status).sort()).toEqual([200, 409]);
    const winner = outcomes[0].status === 200 ? parent.id : peer.id;
    const root = await read(winner === parent.id ? peer.id : parent.id);
    expect(root.parent_task_id).toBeNull();
    expect((await read(winner)).parent_task_id).toBe(root.id);
    expect(
      (
        await call("PATCH", root.id, {
          version: root.version,
          body: { parent_task_id: winner },
        })
      ).status,
    ).toBe(422);

    const before = await Promise.all([
      lists.read(owner.owner, owner.list),
      lists.read(owner.owner, owner.inbox),
    ]);
    const [move, add] = await runConcurrently(() => [
      call("PATCH", root.id, {
        version: root.version,
        body: { list_id: owner.inbox },
      }),
      call("POST", child.id, { body: { title: "Concurrent grandchild" } }),
    ]);
    expect(add.status).toBe(201);
    const grandchild = taskSchema.parse(await add.json());
    if (move.status === 409) {
      const latest = await read(root.id);
      expect(
        (
          await call("PATCH", root.id, {
            version: latest.version,
            body: { list_id: owner.inbox },
          })
        ).status,
      ).toBe(200);
    } else expect(move.status).toBe(200);
    for (const id of [parent.id, peer.id, child.id, grandchild.id])
      expect((await read(id)).list_id).toBe(owner.inbox);
    const [source, destination] = await Promise.all([
      lists.read(owner.owner, owner.list),
      lists.read(owner.owner, owner.inbox),
    ]);
    expect(source.task_count).toBe(before[0].task_count - 3);
    expect(destination.task_count).toBe(before[1].task_count + 4);
    expect(source.version).toBeGreaterThan(before[0].version);
    expect(destination.version).toBeGreaterThan(before[1].version);
  });

  it("allows detaching a subtree but prevents nesting a scheduled occurrence", async () => {
    const parent = await rootTask("Occurrence parent", owner.list);
    const child = await childTask(parent.id, "Detach");
    const grandchild = await childTask(child.id, "Stays with child");
    const current = await read(child.id);
    const detached = await call("PATCH", child.id, {
      version: current.version,
      body: { parent_task_id: null, list_id: owner.inbox },
    });
    expect(detached.status).toBe(200);
    expect(await read(grandchild.id)).toMatchObject({
      parent_task_id: child.id,
      list_id: owner.inbox,
    });
    expect((await tasks.details(owner.owner, parent.id)).task_count).toBe(1);

    const occurrence = randomUUID();
    const {
      rows: [{ version }],
    } = await database.pool.query(
      `INSERT INTO app.tasks (id, user_id, list_id, title, scheduled_local_date, scheduled_due_boundary_utc, scheduled_timezone)
       VALUES ($1, $2, $3, 'Occurrence', '2026-11-20', '2026-11-21T00:00:00Z', 'UTC') RETURNING version`,
      [occurrence, owner.owner, owner.list],
    );
    expect(
      (
        await call("PATCH", occurrence, {
          version,
          body: { parent_task_id: parent.id },
        })
      ).status,
    ).toBe(422);
  });
});
