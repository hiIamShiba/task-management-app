import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { createDisposableDatabase } from "./disposable-database.mjs";

const database = await createDisposableDatabase({
  ...process.env,
  NODE_ENV: "test",
});
try {
  const executable = fileURLToPath(
    new URL("../../node_modules/@playwright/test/cli.js", import.meta.url),
  );
  const child = spawn(
    process.execPath,
    [executable, "test", ...process.argv.slice(2)],
    {
      stdio: "inherit",
      env: {
        ...process.env,
        APP_ORIGIN: "http://127.0.0.1:3100",
        AUTH_SECRET: randomBytes(32).toString("hex"),
        AUTH_CLIENT_IP_HEADER: "",
        NODE_ENV: "production",
        TASK_APP_LOCAL: "1",
        DATABASE_URL: database.pool.options.connectionString,
        TEST_DATABASE_ADMIN_URL: "",
        MIGRATION_DATABASE_URL: "",
        POSTGRES_PASSWORD: "",
      },
    },
  );
  const cancel = () => child.kill();
  process.once("SIGINT", cancel);
  process.once("SIGTERM", cancel);
  try {
    const [exitCode] = await once(child, "exit");
    process.exitCode = exitCode ?? 1;
  } finally {
    process.removeListener("SIGINT", cancel);
    process.removeListener("SIGTERM", cancel);
  }
} finally {
  await database.dispose();
}
