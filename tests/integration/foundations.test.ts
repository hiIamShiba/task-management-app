import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "../../database/migrate.mjs";
import { errorEnvelopeSchema } from "../../src/contracts/errors.ts";
import { taskTitlePatchSchema } from "../../src/contracts/resources.ts";
import { handleApi, jsonResponse } from "../../src/server/api/http.ts";
import { assertRuntimeRole } from "../../src/server/db/pool.ts";
import {
  lockOwnedResources,
  withOwnerTransaction,
} from "../../src/server/db/transaction.ts";
import { createTaskService } from "../../src/server/services/tasks.ts";
import { invokeJson, jsonRequest } from "../support/api-harness.ts";
import { createDisposableDatabase } from "../support/disposable-database.mjs";
import { seedOwners } from "../support/fixtures.ts";

describe("M02 real PostgreSQL foundations", () => {
  let database: Awaited<ReturnType<typeof createDisposableDatabase>>;
  let fixtures: Awaited<ReturnType<typeof seedOwners>>;
  let service: ReturnType<typeof createTaskService>;
  beforeAll(async () => {
    database = await createDisposableDatabase(process.env);
    fixtures = await seedOwners(database.pool);
    service = createTaskService(database.pool);
  });
  afterAll(async () => {
    await database?.dispose();
  });
  const db = () => database.pool;
  const first = () => fixtures[0];
  const second = () => fixtures[1];

  it("applies migrations to an empty random database, then does nothing on repeat", async () => {
    expect(database.name).toMatch(/^task_app_test_[a-f0-9]{32}$/);
    expect(database.applied).toBe(12);
    expect(await migrate(database.migrationUrl)).toHaveLength(0);
    expect(
      (await db().query("SELECT current_database() AS name")).rows[0].name,
    ).toBe(database.name);
    const { rows } = await db().query(
      "SELECT tablename FROM pg_tables WHERE schemaname='app' ORDER BY tablename",
    );
    expect(rows.map((row) => row.tablename)).toEqual([
      "audit_events",
      "auth_rate_limit_buckets",
      "auth_sessions",
      "digest_plans",
      "digest_tasks",
      "email_jobs",
      "in_app_notifications",
      "notification_deliveries",
      "notification_handoffs",
      "notification_jobs",
      "notification_preferences",
      "password_reset_tokens",
      "push_subscriptions",
      "recurrence_series",
      "recurrence_slots",
      "recurrence_template_subtasks",
      "task_lists",
      "task_reminders",
      "tasks",
      "users",
      "verification_accounts",
    ]);
  });

  it("runs with a restricted runtime role that cannot bypass integrity or access migration metadata", async () => {
    await assertRuntimeRole(db());
    for (const sql of [
      "CREATE TABLE app.forbidden (id int)",
      "CREATE SCHEMA forbidden",
      "CREATE DATABASE forbidden",
      "ALTER TABLE app.tasks DISABLE TRIGGER ALL",
      "TRUNCATE app.tasks",
      "SELECT * FROM app_private.migrations",
      "SET ROLE task_app_migrator",
      "DELETE FROM app.audit_events",
      "UPDATE app.audit_events SET outcome='failure'",
    ])
      await expect(db().query(sql)).rejects.toMatchObject({ code: "42501" });
  });

  it("upgrades an M10 database without rewriting existing task or preference state", async () => {
    const previous = await createDisposableDatabase(process.env, 6);
    try {
      expect(previous.applied).toBe(6);
      const [fixture] = await seedOwners(previous.pool);
      const readTask = () =>
        previous.pool.query(
          "SELECT id,user_id,list_id,title,version,schedule_revision FROM app.tasks WHERE id = $1",
          [fixture.parent],
        );
      const before = (await readTask()).rows[0];
      await previous.pool.query(
        "UPDATE app.notification_preferences SET daily_summary_local_time = '07:30' WHERE user_id = $1",
        [fixture.owner],
      );
      expect(await migrate(previous.migrationUrl)).toHaveLength(6);
      expect(await migrate(previous.migrationUrl)).toHaveLength(0);
      expect((await readTask()).rows[0]).toEqual(before);
      expect(
        (
          await previous.pool.query(
            "SELECT daily_summary_enabled,daily_summary_local_time,daily_summary_push_enabled FROM app.notification_preferences WHERE user_id = $1",
            [fixture.owner],
          )
        ).rows[0],
      ).toEqual({
        daily_summary_enabled: true,
        daily_summary_local_time: "07:30:00",
        daily_summary_push_enabled: false,
      });
    } finally {
      await previous.dispose();
    }
  });

  it("creates exactly one protected Inbox and default preferences atomically per user", async () => {
    const owner = first().owner;
    expect(
      (
        await db().query(
          "SELECT id FROM app.task_lists WHERE user_id=$1 AND is_system",
          [owner],
        )
      ).rows,
    ).toHaveLength(1);
    const {
      rows: [preferences],
    } = await db().query(
      "SELECT * FROM app.notification_preferences WHERE user_id=$1",
      [owner],
    );
    expect(preferences.daily_summary_enabled).toBe(true);
    expect(preferences.daily_summary_local_time).toBe("06:00:00");
    expect(preferences.version).toBe(1);
    await expect(
      db().query(
        "INSERT INTO app.task_lists (id,user_id,name,is_system) VALUES ($1,$2,'Inbox',true)",
        [randomUUID(), owner],
      ),
    ).rejects.toMatchObject({ code: "23505" });
    await expect(
      db().query("DELETE FROM app.task_lists WHERE id=$1", [first().inbox]),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      db().query("UPDATE app.task_lists SET is_system=false WHERE id=$1", [
        first().inbox,
      ]),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      db().query("UPDATE app.task_lists SET is_system=true WHERE id=$1", [
        first().list,
      ]),
    ).rejects.toMatchObject({ code: "23514" });
    const transientOwner = randomUUID();
    await expect(
      withOwnerTransaction(db(), transientOwner, async (client) => {
        await client.query(
          "INSERT INTO app.users (id,email,password_hash,display_name) VALUES ($1,$2,'fixture','Rollback')",
          [transientOwner, `${transientOwner}@example.test`],
        );
        throw new Error("injected-after-defaults");
      }),
    ).rejects.toThrow("injected-after-defaults");
    for (const [table, column] of [
      ["users", "id"],
      ["task_lists", "user_id"],
      ["notification_preferences", "user_id"],
    ]) {
      expect(
        (
          await db().query(`SELECT 1 FROM app.${table} WHERE ${column}=$1`, [
            transientOwner,
          ])
        ).rowCount,
      ).toBe(0);
    }
  });

  it("rejects cross-owner/list parents, self references, and changed identities in the database", async () => {
    const a = first(),
      b = second();
    await expect(
      db().query(
        "INSERT INTO app.tasks (id,user_id,list_id,title) VALUES ($1,$2,$3,'Invalid owner')",
        [randomUUID(), a.owner, b.list],
      ),
    ).rejects.toMatchObject({ code: "23503" });
    await expect(
      db().query("UPDATE app.tasks SET parent_task_id=$1 WHERE id=$2", [
        b.parent,
        a.parent,
      ]),
    ).rejects.toMatchObject({ code: "23503" });
    await expect(
      db().query(
        "UPDATE app.tasks SET parent_task_id=$1, list_id=$2 WHERE id=$3",
        [a.parent, a.inbox, a.child],
      ),
    ).rejects.toMatchObject({ code: "23503" });
    await expect(
      db().query("UPDATE app.tasks SET parent_task_id=id WHERE id=$1", [
        a.parent,
      ]),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      db().query("UPDATE app.task_lists SET user_id=$1 WHERE id=$2", [
        b.owner,
        a.list,
      ]),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it.each([
    ["title = ''"],
    ["title = repeat('x',201)"],
    ["title = ' untrimmed '"],
    ["description = repeat('x',10001)"],
    ["priority = 'invalid'"],
    ["status = 'invalid'"],
    ["status = 'completed', completed_at = NULL"],
    ["completed_at = now()"],
    ["due_time = '12:00'"],
    ["due_date = '2026-11-18', due_timezone = 'UTC'"],
    ["due_date = '2026-11-18', due_time = '12:00', due_timezone = 'UTC'"],
    [
      "due_date = '2026-11-18', due_time = '12:00', due_timezone = 'Not/AZone', due_at_utc = now()",
    ],
    ["due_date = 'infinity'"],
  ])("rejects inconsistent task state: %s", async (setClause) => {
    await expect(
      db().query(`UPDATE app.tasks SET ${setClause} WHERE id=$1`, [
        first().parent,
      ]),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("preserves date-only dates, timed instants, and Unicode fields without server-timezone arithmetic", async () => {
    await db().query(
      "UPDATE app.tasks SET due_date='2026-11-18', title=$2 WHERE id=$1",
      [first().child, "😀".repeat(200)],
    );
    const dated = await service.read(first().owner, first().child);
    expect(dated.due_date).toBe("2026-11-18");
    expect(dated.due_time).toBeNull();
    expect(dated.title).toBe("😀".repeat(200));
    await db().query(
      "UPDATE app.tasks SET due_date='2026-11-18',due_time='14:30',due_timezone='Asia/Ho_Chi_Minh',due_at_utc='2026-11-18T07:30:00Z' WHERE id=$1",
      [first().grandchild],
    );
    const timed = await service.read(first().owner, first().grandchild);
    expect(timed.due_time).toBe("14:30");
    expect(timed.due_at_utc).toBe("2026-11-18T07:30:00.000Z");
  });

  it("uses the same 404 envelope for missing and other-owner resources, including mutations without If-Match", async () => {
    const a = first();
    const bodies = [];
    for (const taskId of [second().parent, randomUUID()]) {
      const response = await handleApi(
        jsonRequest({}),
        async () => jsonResponse(await service.read(a.owner, taskId)),
        () => {},
      );
      expect(response.status).toBe(404);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      bodies.push(errorEnvelopeSchema.parse(await response.json()).error);
      const mutation = await invokeJson(
        jsonRequest({ title: "attack" }),
        taskTitlePatchSchema,
        (input, requestId) =>
          service.rename(a.owner, taskId, input, null, requestId),
      );
      expect(mutation.status).toBe(404);
    }
    expect(bodies[0]).toEqual(bodies[1]);
  });

  it("serves ETags, enforces 428/409, and treats SQL payloads as data through the API harness", async () => {
    const a = first();
    const original = await service.read(a.owner, a.parent);
    const change = (ifMatch: string | null, title: string) =>
      invokeJson(
        jsonRequest({ title }),
        taskTitlePatchSchema,
        (input, requestId) =>
          service.rename(a.owner, a.parent, input, ifMatch, requestId),
      );
    expect((await change(null, "Missing version")).status).toBe(428);
    const payload = "'; DROP TABLE app.tasks; --";
    const updated = await change(`"${original.version}"`, payload);
    expect(updated.status).toBe(200);
    expect(updated.headers.get("ETag")).toBe(`"${original.version + 1}"`);
    expect(updated.headers.get("Cache-Control")).toBe("no-store");
    expect((await updated.json()).title).toBe(payload);
    expect(
      (await change(`"${original.version}"`, "stale overwrite")).status,
    ).toBe(409);
    expect((await service.read(a.owner, a.parent)).title).toBe(payload);
    const {
      rows: [event],
    } = await db().query(
      "SELECT * FROM app.audit_events WHERE resource_id=$1 ORDER BY occurred_at DESC LIMIT 1",
      [a.parent],
    );
    expect(event.request_id).toBe(updated.headers.get("X-Request-ID"));
    expect(JSON.stringify(event)).not.toContain(payload);
  });

  it("serializes concurrent edits per owner so exactly one matching version succeeds", async () => {
    const a = second();
    const original = await service.read(a.owner, a.parent);
    const results = await Promise.allSettled(
      ["Concurrent A", "Concurrent B"].map((title) =>
        service.rename(
          a.owner,
          a.parent,
          { title },
          `"${original.version}"`,
          randomUUID(),
        ),
      ),
    );
    expect(
      results.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(1);
    const failure = results.find((result) => result.status === "rejected");
    expect(failure).toMatchObject({ reason: { code: "VERSION_CONFLICT" } });
    expect((await service.read(a.owner, a.parent)).version).toBe(
      original.version + 1,
    );
  });

  it("locks deduplicated owned resources in fixed table/UUID order and denies other owners", async () => {
    const a = first();
    await withOwnerTransaction(db(), a.owner, (client) =>
      lockOwnedResources(client, a.owner, {
        lists: [a.list, a.inbox, a.list],
        tasks: [a.grandchild, a.parent, a.child],
      }),
    );
    await expect(
      withOwnerTransaction(db(), a.owner, (client) =>
        lockOwnedResources(client, a.owner, { tasks: [second().parent] }),
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("rolls back service changes when the audit write fails and returns the connection to the pool", async () => {
    const a = first();
    const before = await service.read(a.owner, a.parent);
    const migration = new pg.Client({
      connectionString: database.migrationUrl,
    });
    try {
      await migration.connect();
      await migration.query(
        "REVOKE INSERT ON app.audit_events FROM task_app_runtime",
      );
      await expect(
        service.rename(
          a.owner,
          a.parent,
          { title: "Must roll back" },
          `"${before.version}"`,
          randomUUID(),
        ),
      ).rejects.toMatchObject({ code: "42501" });
      expect(await service.read(a.owner, a.parent)).toEqual(before);
    } finally {
      await migration.query(
        "GRANT INSERT ON app.audit_events TO task_app_runtime",
      );
      await migration.end();
    }
    expect(db().waitingCount).toBe(0);
  });

  it("rolls back an injected failure after partial nested-tree writes, including membership versions", async () => {
    const a = first();
    const tree = [a.parent, a.child, a.grandchild];
    const before = (
      await db().query(
        "SELECT id,status,completed_at,version FROM app.tasks WHERE id=ANY($1::uuid[]) ORDER BY id",
        [tree],
      )
    ).rows;
    const listBefore = (
      await db().query("SELECT version FROM app.task_lists WHERE id=$1", [
        a.list,
      ])
    ).rows[0].version;
    await expect(
      withOwnerTransaction(db(), a.owner, async (client) => {
        await client.query(
          "UPDATE app.tasks SET status='completed',completed_at=transaction_timestamp() WHERE id=ANY($1::uuid[]) AND user_id=$2",
          [tree.slice(0, 2), a.owner],
        );
        await client.query("DELETE FROM app.tasks WHERE id=$1 AND user_id=$2", [
          a.grandchild,
          a.owner,
        ]);
        throw new Error("injected-mid-tree");
      }),
    ).rejects.toThrow("injected-mid-tree");
    expect(
      (
        await db().query(
          "SELECT id,status,completed_at,version FROM app.tasks WHERE id=ANY($1::uuid[]) ORDER BY id",
          [tree],
        )
      ).rows,
    ).toEqual(before);
    expect(
      (
        await db().query("SELECT version FROM app.task_lists WHERE id=$1", [
          a.list,
        ])
      ).rows[0].version,
    ).toBe(listBefore);
  });

  it("tracks membership versions and rolls back cascading list deletion without touching other owners", async () => {
    const a = first(),
      b = second();
    const before = (
      await db().query("SELECT version FROM app.task_lists WHERE id=$1", [
        a.list,
      ])
    ).rows[0].version;
    const newTask = randomUUID();
    await withOwnerTransaction(db(), a.owner, (client) =>
      client.query(
        "INSERT INTO app.tasks (id,user_id,list_id,title) VALUES ($1,$2,$3,'New membership')",
        [newTask, a.owner, a.list],
      ),
    );
    expect(
      (
        await db().query("SELECT version FROM app.task_lists WHERE id=$1", [
          a.list,
        ])
      ).rows[0].version,
    ).toBe(before + 1);
    const count = (
      await db().query(
        "SELECT count(*)::int AS count FROM app.tasks WHERE list_id=$1",
        [a.list],
      )
    ).rows[0].count;
    await expect(
      withOwnerTransaction(db(), a.owner, async (client) => {
        await client.query(
          "DELETE FROM app.task_lists WHERE user_id=$1 AND id=$2",
          [a.owner, a.list],
        );
        expect(
          (
            await client.query("SELECT 1 FROM app.tasks WHERE list_id=$1", [
              a.list,
            ])
          ).rowCount,
        ).toBe(0);
        throw new Error("injected-after-cascade");
      }),
    ).rejects.toThrow("injected-after-cascade");
    expect(
      (
        await db().query(
          "SELECT count(*)::int AS count FROM app.tasks WHERE list_id=$1",
          [a.list],
        )
      ).rows[0].count,
    ).toBe(count);
    await withOwnerTransaction(db(), a.owner, (client) =>
      client.query("DELETE FROM app.task_lists WHERE user_id=$1 AND id=$2", [
        a.owner,
        a.list,
      ]),
    );
    expect(
      (await db().query("SELECT 1 FROM app.tasks WHERE list_id=$1", [a.list]))
        .rowCount,
    ).toBe(0);
    expect((await service.read(b.owner, b.parent)).id).toBe(b.parent);
  });
});
