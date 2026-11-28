import { randomUUID } from "node:crypto";
import { expect, test, type APIResponse } from "../support/browser-test";
import pg from "pg";

if (process.env.TASK_APP_PROFILE === "1") {
  test("measures task CRUD and a 121-node subtree against a disposable production build", async ({
    request,
    baseURL,
    extraHTTPHeaders,
  }) => {
    test.setTimeout(90_000);
    const url = new URL(process.env.DATABASE_URL ?? "");
    if (
      !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
      !/^\/task_app_test_[a-f0-9]{32}$/.test(url.pathname)
    )
      throw new Error(
        "Performance fixtures require a disposable local database",
      );
    const db = new pg.Pool({ connectionString: url.href, max: 2 });
    const email = `${randomUUID()}@example.test`;
    const password = "Performance verification password 2026";
    const csrf = async () => ({
      ...extraHTTPHeaders,
      Origin: baseURL!,
      "X-CSRF-Token": (await (await request.get("/api/v1/auth/csrf")).json())
        .csrf_token,
    });
    const requestVersion = (version: number) => ({
      "If-Match": `"${version}"`,
    });
    try {
      expect(
        (
          await request.post("/api/v1/auth/register", {
            headers: await csrf(),
            data: {
              email,
              password,
              locale: "en",
              display_name: "Performance fixture",
              timezone: "UTC",
            },
          })
        ).status(),
      ).toBe(202);
      expect(
        (
          await request.post("/api/v1/auth/login", {
            headers: await csrf(),
            data: { email, password },
          })
        ).status(),
      ).toBe(200);
      const { id: owner } = await (await request.get("/api/v1/me")).json();
      const {
        rows: [inbox],
      } = await db.query<{ id: string }>(
        "SELECT id FROM app.task_lists WHERE user_id = $1 AND is_system",
        [owner],
      );
      const root = randomUUID();
      await db.query(
        `INSERT INTO app.task_lists (id, user_id, name)
         SELECT gen_random_uuid(), $1, 'Fixture list ' || number FROM generate_series(1, 4) number`,
        [owner],
      );
      await db.query(
        `WITH lists AS (SELECT id FROM app.task_lists WHERE user_id = $1 ORDER BY id)
         INSERT INTO app.tasks (id, user_id, list_id, title, due_date)
         SELECT gen_random_uuid(), $1, lists.id, 'Fixture task ' || number,
           CASE WHEN number % 4 > 0 THEN '2026-11-01'::date + number % 60 END
         FROM lists CROSS JOIN generate_series(1, 200) number`,
        [owner],
      );
      await db.query(
        `WITH task_ids AS MATERIALIZED (
           SELECT number, CASE WHEN number = 1 THEN $3::uuid ELSE gen_random_uuid() END AS id
           FROM generate_series(1, 121) number
         )
         INSERT INTO app.tasks (id, user_id, list_id, parent_task_id, title)
         SELECT t.id, $1, $2, p.id, 'Tree ' || t.number
         FROM task_ids t LEFT JOIN task_ids p ON p.number = ((t.number - 2) / 3) + 1 AND t.number > 1
         ORDER BY t.number`,
        [owner, inbox.id, root],
      );

      const samples: Record<string, number[]> = {};
      async function timed(
        operation: string,
        send: () => Promise<APIResponse>,
        status: number,
        measure = true,
      ) {
        const started = performance.now();
        const response = await send();
        const value = status === 204 ? null : await response.json();
        if (measure)
          (samples[operation] ??= []).push(performance.now() - started);
        expect(response.status(), operation).toBe(status);
        return value;
      }
      const headers = await csrf();
      async function crud(measure: boolean) {
        const row = await timed(
          "create",
          () =>
            request.post("/api/v1/tasks", {
              headers,
              data: { title: "Measured task" },
            }),
          201,
          measure,
        );
        const path = `/api/v1/tasks/${row.id}`;
        await timed("read", () => request.get(path), 200, measure);
        const edited = await timed(
          "update",
          () =>
            request.patch(path, {
              headers: { ...headers, ...requestVersion(row.version) },
              data: { title: "Measured edit" },
            }),
          200,
          measure,
        );
        await timed(
          "delete",
          () =>
            request.delete(path, {
              headers: { ...headers, ...requestVersion(edited.version) },
            }),
          204,
          measure,
        );
      }
      for (let index = 0; index < 8; index++) await crud(false);
      await Promise.all(
        Array.from({ length: 4 }, async () => {
          for (let index = 0; index < 20; index++) await crud(true);
        }),
      );

      const tree = `/api/v1/tasks/${root}`;
      const read = await timed("tree_read", () => request.get(tree), 200);
      expect(read.task_count).toBe(121);
      await timed(
        "tree_complete",
        () =>
          request.patch(tree, {
            headers: { ...headers, ...requestVersion(read.task.version) },
            data: { status: "completed" },
          }),
        200,
      );
      const { rows } = await db.query(
        `EXPLAIN (ANALYZE, FORMAT JSON)
         SELECT id FROM app.tasks WHERE user_id = $1 AND list_id = $2
         ORDER BY created_at DESC, id DESC LIMIT 50`,
        [owner, inbox.id],
      );
      type Plan = {
        "Node Type": string;
        "Index Name"?: string;
        Plans?: Plan[];
      };
      const nodes = (plan: Plan): string[] => [
        plan["Index Name"] ?? plan["Node Type"],
        ...(plan.Plans ?? []).flatMap(nodes),
      ];
      const report = Object.fromEntries(
        Object.entries(samples).map(([operation, values]) => {
          const sorted = [...values].sort((a, b) => a - b);
          return [
            operation,
            {
              samples: sorted.length,
              p95_ms: Number(
                sorted[Math.ceil(sorted.length * 0.95) - 1].toFixed(2),
              ),
            },
          ];
        }),
      );
      console.log(
        JSON.stringify({
          fixture_tasks: 1121,
          concurrency: 4,
          http: report,
          inbox_plan: nodes(rows[0]["QUERY PLAN"][0].Plan),
        }),
      );
    } finally {
      await db.end();
    }
  });
}
