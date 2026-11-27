import "server-only";
import { randomBytes, randomUUID } from "node:crypto";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Pool } from "pg";
import { Temporal } from "temporal-polyfill";
import { registerAccount } from "../src/server/auth/accounts.ts";
import { loopbackHosts } from "../src/server/auth/config.ts";
import { calendar } from "../src/server/calendar.ts";
import { closePool, getPool } from "../src/server/db/pool.ts";
import { readServerEnvironment } from "../src/server/env.ts";
import { readMailKey } from "../src/server/mail/outbox.ts";
import { createListService } from "../src/server/services/lists.ts";
import { createRecurrenceService } from "../src/server/services/recurrence.ts";
import { createTaskService } from "../src/server/services/tasks.ts";

export type UatSeedResult = {
  ownerA: {
    email: string;
    userId: string;
    workListId: string;
    disposableListId: string;
    parentTaskId: string;
    created: boolean;
  };
  ownerB: {
    email: string;
    userId: string;
    privateTaskId: string;
    created: boolean;
  };
};

const fixtureTimezone = "Asia/Ho_Chi_Minh";

export async function seedUatFixtures(
  pool: Pool,
  options: {
    mailKey: Buffer;
    ownerAEmail?: string;
    ownerBEmail?: string;
    ownerAPassword: string;
    ownerBPassword: string;
    now?: Date;
  },
): Promise<UatSeedResult> {
  const seedInstant = (options.now ?? new Date()).toISOString();
  const ownerAEmail = options.ownerAEmail ?? "owner-a@uat.local";
  const ownerBEmail = options.ownerBEmail ?? "owner-b@uat.local";

  const existingA = await pool.query<{ id: string }>(
    "SELECT id FROM app.users WHERE email = $1",
    [ownerAEmail],
  );
  const existingB = await pool.query<{ id: string }>(
    "SELECT id FROM app.users WHERE email = $1",
    [ownerBEmail],
  );

  const lists = createListService(pool);
  const tasks = createTaskService(pool);
  const recurrence = createRecurrenceService(pool);

  let ownerAId = existingA.rows[0]?.id;
  let ownerACreated = false;
  let workListId = "";
  let disposableListId = "";
  let parentTaskId = "";

  if (!ownerAId) {
    await registerAccount(
      pool,
      {
        email: ownerAEmail,
        password: options.ownerAPassword,
        display_name: "UAT Owner A",
        timezone: fixtureTimezone,
        locale: "en",
      },
      options.mailKey,
    );
    const {
      rows: [userA],
    } = await pool.query<{ id: string }>(
      "SELECT id FROM app.users WHERE email = $1",
      [ownerAEmail],
    );
    ownerAId = userA.id;
    ownerACreated = true;

    const workList = await lists.create(ownerAId, "Work");
    const disposableList = await lists.create(
      ownerAId,
      "Disposable List (UAT-20)",
    );
    workListId = workList.id;
    disposableListId = disposableList.id;

    const localDate = Temporal.PlainDate.from(
      calendar.localDate(seedInstant, fixtureTimezone),
    );
    const today = localDate.toString();
    const yesterday = localDate.subtract({ days: 1 }).toString();
    const tomorrow = localDate.add({ days: 1 }).toString();
    const nextWeek = localDate.add({ days: 5 }).toString();
    const nextMonday = localDate
      .add({ days: (8 - localDate.dayOfWeek) % 7 })
      .toString();

    // Core tasks across Inbox and Work for UAT-03, UAT-04, UAT-05, UAT-09, UAT-21, AT-08, AT-10
    await tasks.create(ownerAId, {
      title: "UAT Inbox undated task",
      priority: "low",
    });
    await tasks.create(ownerAId, {
      title: "UAT Today date-only task",
      list_id: workList.id,
      due_date: today,
      priority: "high",
    });
    await tasks.create(ownerAId, {
      title: "UAT Timed reminder task",
      list_id: workList.id,
      due_date: tomorrow,
      due_time: "14:00",
      priority: "urgent",
      reminder_offsets_minutes: [30, 60, 120],
    });
    await tasks.create(ownerAId, {
      title: "UAT Overdue task",
      list_id: workList.id,
      due_date: yesterday,
      priority: "urgent",
    });
    await tasks.create(ownerAId, {
      title: "UAT Upcoming task",
      list_id: workList.id,
      due_date: nextWeek,
      priority: "medium",
    });
    const doneTask = await tasks.create(ownerAId, {
      title: "UAT Completed task",
      list_id: workList.id,
      due_date: today,
      priority: "low",
    });
    await tasks.edit(
      ownerAId,
      doneTask.id,
      { status: "completed" },
      `"${doneTask.version}"`,
      randomUUID(),
    );

    // Parent task with 3 incomplete descendants for UAT-07 / UAT-08
    const parent = await tasks.create(ownerAId, {
      title: "UAT Parent task (3 descendants)",
      list_id: workList.id,
      due_date: today,
      priority: "high",
    });
    parentTaskId = parent.id;
    const child1 = await tasks.createSubtask(ownerAId, parent.id, {
      title: "UAT Child 1",
    });
    await tasks.createSubtask(ownerAId, parent.id, {
      title: "UAT Child 2",
    });
    await tasks.createSubtask(ownerAId, child1.id, {
      title: "UAT Grandchild 1.1",
    });

    // Weekly Mon/Wed/Fri series for UAT-12
    await recurrence.create(ownerAId, {
      list_id: workList.id,
      template: {
        title: "UAT Weekly Mon/Wed/Fri",
        priority: "medium",
        due_time: "09:00",
        reminder_offsets_minutes: [],
      },
      start_date: nextMonday,
      timezone: fixtureTimezone,
      rule: {
        frequency: "weekly",
        interval_weeks: 1,
        weekdays: [1, 3, 5],
      },
    });

    // Disposable list with recurring series for UAT-20
    await recurrence.create(ownerAId, {
      list_id: disposableList.id,
      template: {
        title: "UAT Disposable recurring task",
        priority: "medium",
        due_time: "10:00",
        reminder_offsets_minutes: [],
      },
      start_date: nextMonday,
      timezone: fixtureTimezone,
      rule: {
        frequency: "weekly",
        interval_weeks: 1,
        weekdays: [1, 3, 5],
      },
    });
  }

  let ownerBId = existingB.rows[0]?.id;
  let ownerBCreated = false;
  let privateTaskId = "";

  if (!ownerBId) {
    await registerAccount(
      pool,
      {
        email: ownerBEmail,
        password: options.ownerBPassword,
        display_name: "UAT Owner B",
        timezone: fixtureTimezone,
        locale: "vi",
      },
      options.mailKey,
    );
    const {
      rows: [userB],
    } = await pool.query<{ id: string }>(
      "SELECT id FROM app.users WHERE email = $1",
      [ownerBEmail],
    );
    ownerBId = userB.id;
    ownerBCreated = true;

    const privateTask = await tasks.create(ownerBId, {
      title: "Owner B Private Task (UAT-02)",
      priority: "urgent",
    });
    privateTaskId = privateTask.id;
  } else {
    const existingTask = await pool.query<{ id: string }>(
      "SELECT id FROM app.tasks WHERE user_id = $1 ORDER BY created_at LIMIT 1",
      [ownerBId],
    );
    privateTaskId = existingTask.rows[0]?.id ?? "";
  }

  return {
    ownerA: {
      email: ownerAEmail,
      userId: ownerAId,
      workListId,
      disposableListId,
      parentTaskId,
      created: ownerACreated,
    },
    ownerB: {
      email: ownerBEmail,
      userId: ownerBId,
      privateTaskId,
      created: ownerBCreated,
    },
  };
}

if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
) {
  const allowRemote = process.argv.includes("--allow-remote");
  const env = readServerEnvironment();
  const dbUrl = new URL(env.DATABASE_URL);
  if (!allowRemote && !loopbackHosts.includes(dbUrl.hostname)) {
    console.error(
      "Refusing to seed UAT fixtures on a non-loopback database without --allow-remote",
    );
    process.exit(1);
  }
  const ownerAPassword =
    process.env.UAT_OWNER_A_PASSWORD ||
    `UatA-${randomBytes(9).toString("base64url")}!`;
  const ownerBPassword =
    process.env.UAT_OWNER_B_PASSWORD ||
    `UatB-${randomBytes(9).toString("base64url")}!`;
  const generatedPasswords =
    !process.env.UAT_OWNER_A_PASSWORD || !process.env.UAT_OWNER_B_PASSWORD;

  try {
    const pool = await getPool();
    const result = await seedUatFixtures(pool, {
      mailKey: readMailKey(),
      ownerAPassword,
      ownerBPassword,
    });
    console.log(
      JSON.stringify(
        {
          seeded: true,
          ...result,
          credentials_note: generatedPasswords
            ? "Ephemeral local UAT passwords generated for this run only (not stored in git)."
            : "Used operator-supplied UAT_OWNER_A_PASSWORD / UAT_OWNER_B_PASSWORD.",
          ...(result.ownerA.created && !process.env.UAT_OWNER_A_PASSWORD
            ? { ownerA_password: ownerAPassword }
            : {}),
          ...(result.ownerB.created && !process.env.UAT_OWNER_B_PASSWORD
            ? { ownerB_password: ownerBPassword }
            : {}),
        },
        null,
        2,
      ),
    );
  } finally {
    await closePool();
  }
}
