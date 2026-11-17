import { constants } from "node:fs";
import { copyFile, readFile, writeFile } from "node:fs/promises";

try {
  await copyFile(
    new URL("../.env.example", import.meta.url),
    new URL("../.env", import.meta.url),
    constants.COPYFILE_EXCL,
  );
  console.log("Created .env with local development settings.");
} catch (error) {
  if (error.code !== "EEXIST") throw error;
  const target = new URL("../.env", import.meta.url);
  let current = await readFile(target, "utf8");
  const example = await readFile(
    new URL("../.env.example", import.meta.url),
    "utf8",
  );
  // Upgrade only M01's exact published local default, never custom credentials.
  current = current.replace(
    /^DATABASE_URL=postgresql:\/\/task_app:task_management_local@localhost:5433\/task_management\r?$/m,
    "DATABASE_URL=postgresql://task_app_runtime:runtime_local_only@localhost:5433/task_management",
  );
  for (const key of [
    "MIGRATION_DATABASE_URL",
    "TEST_DATABASE_ADMIN_URL",
    "DB_POOL_MAX",
    "CURSOR_SECRET",
  ]) {
    if (!new RegExp(`^${key}=`, "m").test(current))
      current += `\n${example.match(new RegExp(`^${key}=.*$`, "m"))[0]}\n`;
  }
  if (current !== (await readFile(target, "utf8"))) {
    await writeFile(target, current);
    console.log(
      "Updated M01 local defaults and added missing M02 configuration. Custom values preserved.",
    );
  } else console.log("Existing .env preserved.");
}

console.log(
  "Start PostgreSQL with npm run db:up, then db:provision and db:migrate. See database/README.md for custom credentials.",
);
