import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import webPush from "web-push";
import { createDisposableDatabase } from "./disposable-database.mjs";

const database = await createDisposableDatabase({
  ...process.env,
  NODE_ENV: "test",
});
let captureDirectory;
try {
  captureDirectory = await mkdtemp(join(tmpdir(), "task-app-mail-"));
  const vapid = webPush.generateVAPIDKeys();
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
        MAIL_OUTBOX_KEY: randomBytes(32).toString("hex"),
        MAIL_CAPTURE_DIR: captureDirectory,
        PUSH_VAPID_PUBLIC_KEY: vapid.publicKey,
        PUSH_VAPID_PRIVATE_KEY: vapid.privateKey,
        PUSH_VAPID_SUBJECT: "mailto:push-test@example.test",
        PUSH_ENCRYPTION_KEYS: JSON.stringify({
          1: randomBytes(32).toString("hex"),
        }),
        PUSH_ENCRYPTION_VERSION: "1",
        AUTH_CLIENT_IP_HEADER: "x-task-test-peer",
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
  try {
    await database.dispose();
  } finally {
    if (
      captureDirectory &&
      dirname(resolve(captureDirectory)) === resolve(tmpdir()) &&
      basename(captureDirectory).startsWith("task-app-mail-")
    )
      await rm(captureDirectory, { recursive: true, force: true });
  }
}
