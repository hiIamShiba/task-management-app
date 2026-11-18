import { randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { copyFile, readFile, writeFile } from "node:fs/promises";

const examplePath = new URL("../.env.example", import.meta.url);
const target = new URL("../.env", import.meta.url);
try {
  await copyFile(examplePath, target, constants.COPYFILE_EXCL);
  console.log("Created .env with local development settings.");
} catch (error) {
  if (error.code !== "EEXIST") throw error;
}

const [original, example] = await Promise.all([
  readFile(target, "utf8"),
  readFile(examplePath, "utf8"),
]);
// Upgrade only the exact published local M01 database default.
let current = original.replace(
  /^DATABASE_URL=postgresql:\/\/task_app:task_management_local@localhost:5433\/task_management\r?$/m,
  "DATABASE_URL=postgresql://task_app_runtime:runtime_local_only@localhost:5433/task_management",
);
const hasKey = (key) =>
  new RegExp(`^[ \\t]*(?:export[ \\t]+)?${key}[ \\t]*=`, "m").test(current);
for (const key of [
  "MIGRATION_DATABASE_URL",
  "TEST_DATABASE_ADMIN_URL",
  "DB_POOL_MAX",
  "CURSOR_SECRET",
  "APP_ORIGIN",
]) {
  if (!hasKey(key))
    current += `\n${example.match(new RegExp(`^${key}=.*$`, "m"))[0]}\n`;
}
for (const key of ["AUTH_SECRET", "MAIL_OUTBOX_KEY"]) {
  if (!hasKey(key)) current += `\n${key}=\n`;
  const emptySecret = new RegExp(`^(${key}=)[ \\t]*(\\r?)$`, "m");
  if (emptySecret.test(current)) {
    const secret = randomBytes(32).toString("hex");
    current = current.replace(
      emptySecret,
      (_, prefix, tail) => `${prefix}${secret}${tail}`,
    );
  }
}
if (current !== original) {
  await writeFile(target, current);
  console.log(
    "Updated local setup defaults and added missing configuration. Custom values preserved.",
  );
} else console.log("Existing .env preserved.");

console.log(
  "Start PostgreSQL with npm run db:up, then db:provision and db:migrate. See database/README.md for custom credentials.",
);
