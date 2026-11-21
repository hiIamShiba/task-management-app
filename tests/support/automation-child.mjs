import pg from "pg";
import { processAutomationClaim } from "../../src/server/automation/worker.ts";
import { createFixtureOccurrence } from "./automation-fixtures.ts";

const pool = new pg.Pool({ connectionString: process.env.AUTOMATION_TEST_URL });
const pause = (task) => {
  process.send({ task });
  return new Promise((resolve) => process.once("message", resolve));
};

process.once("message", async ({ claim, workerId, crashAt }) => {
  try {
    if (crashAt === "after-commit") {
      pool.on("connect", (client) => {
        const query = client.query.bind(client);
        client.query = (sql, ...args) =>
          sql === "COMMIT"
            ? query(sql, ...args).then(() => pause())
            : query(sql, ...args);
      });
    }
    await processAutomationClaim(
      pool,
      workerId,
      {
        generate: async (client, series) => {
          const task = await createFixtureOccurrence(client, series);
          if (crashAt === "before-commit") await pause(task);
          return null;
        },
        push: {
          prepare: async () => ({ messageKey: "fixture", parameters: {} }),
          transport: {
            send: async () => {
              await pause();
              return "accepted";
            },
          },
        },
      },
      claim,
    );
  } finally {
    await pool.end();
    process.disconnect();
  }
});
