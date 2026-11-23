import "server-only";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import pg from "pg";
import {
  MIGRATION_ROLE,
  RUNTIME_ROLE,
  provisionRoles,
} from "../database/provision.mjs";
import {
  createDisposableDatabase,
  testConfiguration,
} from "../tests/support/disposable-database.mjs";
import { registerAccount } from "../src/server/auth/accounts.ts";
import { createListService } from "../src/server/services/lists.ts";
import { createTaskService } from "../src/server/services/tasks.ts";
import { createRecurrenceService } from "../src/server/services/recurrence.ts";
import { generateOccurrences } from "../src/server/recurrence/generation.ts";
import { planDueDigests } from "../src/server/notifications/digest-plan.ts";
import { writeDigest } from "../src/server/notifications/digest.ts";
import { runWorker } from "../workers/loop.ts";

function runDockerPg(args: string[], input?: Buffer): Buffer {
  return execFileSync(
    "docker",
    ["compose", "exec", "-T", "postgres", ...args],
    {
      input,
      maxBuffer: 64 * 1024 * 1024,
    },
  );
}

async function main() {
  const env = { ...process.env, NODE_ENV: "test" };
  const config = testConfiguration(env);
  const pgUser = decodeURIComponent(config.admin.username);

  const startedAt = performance.now();
  const sourceDb = await createDisposableDatabase(env);
  const migrateMs = Math.round(performance.now() - startedAt);

  const restoreDbName = `task_app_test_${randomUUID().replaceAll("-", "")}`;
  const admin = new pg.Client({ connectionString: config.admin.href });
  let restoreCreated = false;
  let restorePool: pg.Pool | undefined;

  try {
    // 1. Seed source database with an account, lists, tasks, a recurring series,
    //    a deleted list (whose data must not reappear), and an expired worker lease.
    const mailKey = Buffer.alloc(32, 7);
    const email = `drill-${randomUUID().slice(0, 8)}@example.com`;
    await registerAccount(
      sourceDb.pool,
      {
        email,
        password: "DrillPassword123!",
        display_name: "Restore Drill",
        timezone: "Asia/Ho_Chi_Minh",
        locale: "en",
      },
      mailKey,
    );
    const {
      rows: [user],
    } = await sourceDb.pool.query<{ id: string }>(
      "SELECT id FROM app.users WHERE email = $1",
      [email],
    );
    assert(user, "Expected seeded user");

    const lists = createListService(sourceDb.pool);
    const tasks = createTaskService(sourceDb.pool);
    const recurrence = createRecurrenceService(sourceDb.pool);

    const keepList = await lists.create(user.id, "Preserved List");
    const doomedList = await lists.create(user.id, "Deleted Before Backup");
    const keepTask = await tasks.create(user.id, {
      title: "Preserved task",
      list_id: keepList.id,
      due_date: "2026-11-24",
    });
    await tasks.create(user.id, {
      title: "Doomed task",
      list_id: doomedList.id,
      due_date: "2026-11-24",
    });

    const createdSeries = await recurrence.create(user.id, {
      list_id: keepList.id,
      template: {
        title: "Weekly drill series",
        priority: "medium",
        due_time: "09:00",
        reminder_offsets_minutes: [],
      },
      start_date: "2026-11-23",
      timezone: "Asia/Ho_Chi_Minh",
      rule: {
        frequency: "weekly",
        interval_weeks: 1,
        weekdays: [1, 3, 5],
      },
    });

    // Delete doomedList before backup to verify deleted records never resurrect.
    const doomedFresh = await lists.read(user.id, doomedList.id);
    await lists.delete(
      user.id,
      doomedList.id,
      `"${doomedFresh.version}"`,
      randomUUID(),
    );

    // Simulate a worker crash mid-lease on the recurrence generation job.
    await sourceDb.pool.query(
      `UPDATE app.notification_jobs
       SET status = 'processing',
           next_attempt_at = now() - interval '10 minutes',
           lease_until = now() - interval '2 minutes',
           lease_token = $1
       WHERE user_id = $2 AND kind = 'recurrence'`,
      [randomUUID(), user.id],
    );

    // 2. Logical backup via pg_dump inside the PostgreSQL container.
    const dumpStart = performance.now();
    const dumpBytes = runDockerPg([
      "pg_dump",
      "-U",
      pgUser,
      "-d",
      sourceDb.name,
      "--format=plain",
      "--no-owner",
    ]);
    const dumpMs = Math.round(performance.now() - dumpStart);
    assert(dumpBytes.byteLength > 1000, "Expected non-empty SQL dump");

    // 3. Create an isolated empty target database and restore the dump.
    await admin.connect();
    await provisionRoles(admin, config.migration, config.runtime);
    await admin.query(
      `CREATE DATABASE ${restoreDbName} OWNER ${MIGRATION_ROLE}`,
    );
    restoreCreated = true;
    await admin.query(
      `REVOKE CONNECT ON DATABASE ${restoreDbName} FROM PUBLIC`,
    );
    await admin.query(
      `GRANT CONNECT ON DATABASE ${restoreDbName} TO ${MIGRATION_ROLE}, ${RUNTIME_ROLE}`,
    );

    const restoreStart = performance.now();
    runDockerPg(
      [
        "psql",
        "-U",
        pgUser,
        "-d",
        restoreDbName,
        "-v",
        "ON_ERROR_STOP=1",
        "-q",
      ],
      dumpBytes,
    );
    const restoreMs = Math.round(performance.now() - restoreStart);

    // 4. Connect as the restricted runtime role and run worker recovery.
    const runtimeUrl = new URL(config.runtime);
    runtimeUrl.pathname = `/${restoreDbName}`;
    restorePool = new pg.Pool({
      connectionString: runtimeUrl.href,
      max: 5,
      connectionTimeoutMillis: 5_000,
      statement_timeout: 10_000,
      lock_timeout: 5_000,
    });
    restorePool.on("error", () => {});

    const recoveryStart = performance.now();
    await runWorker(restorePool, new AbortController().signal, {
      accountMail: async () => 0,
      automation: {
        generate: generateOccurrences,
        planDigests: planDueDigests,
        writeDigest,
      },
      once: true,
    });
    const recoveryMs = Math.round(performance.now() - recoveryStart);

    // 5. Verify data integrity, lease recovery, and non-resurrection of deleted records.
    const [restoredLists, restoredTasks, doomedCount, expiredClaims] =
      await Promise.all([
        restorePool.query<{ name: string }>(
          "SELECT name FROM app.task_lists WHERE user_id = $1 ORDER BY name",
          [user.id],
        ),
        restorePool.query<{ id: string; title: string }>(
          "SELECT id, title FROM app.tasks WHERE user_id = $1",
          [user.id],
        ),
        restorePool.query<{ count: number }>(
          "SELECT count(*)::int AS count FROM app.task_lists WHERE id = $1",
          [doomedList.id],
        ),
        restorePool.query<{ count: number }>(
          `SELECT count(*)::int AS count FROM app.notification_jobs
           WHERE user_id = $1 AND status = 'processing' AND lease_until <= now()`,
          [user.id],
        ),
      ]);

    assert.equal(
      doomedCount.rows[0].count,
      0,
      "Deleted list must not reappear",
    );
    assert(
      restoredLists.rows.some((r) => r.name === "Preserved List"),
      "Preserved list missing after restore",
    );
    assert(
      restoredTasks.rows.some((r) => r.id === keepTask.id),
      "Preserved task missing after restore",
    );
    assert(
      restoredTasks.rows.some(
        (r) => r.title === createdSeries.series.template.title,
      ),
      "Recurring series occurrence missing after restore",
    );
    assert.equal(
      expiredClaims.rows[0].count,
      0,
      "Expired worker lease must be recovered after restore",
    );

    console.log(
      JSON.stringify(
        {
          status: "passed",
          migrations_applied: sourceDb.applied,
          dump_bytes: dumpBytes.byteLength,
          timings_ms: {
            fresh_migrate: migrateMs,
            pg_dump: dumpMs,
            pg_restore: restoreMs,
            worker_recovery: recoveryMs,
          },
          assertions: {
            preserved_list_present: true,
            preserved_task_present: true,
            recurring_series_present: true,
            deleted_list_absent: true,
            expired_lease_recovered: true,
          },
        },
        null,
        2,
      ),
    );
  } finally {
    await restorePool?.end().catch(() => {});
    if (restoreCreated) {
      await admin
        .query(`DROP DATABASE ${restoreDbName} WITH (FORCE)`)
        .catch(() => {});
    }
    await admin.end().catch(() => {});
    await sourceDb.dispose();
  }
}

await main();
