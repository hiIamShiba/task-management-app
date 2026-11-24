import { runner } from "node-pg-migrate";
import { fileURLToPath } from "node:url";

export async function migrate(databaseUrl, count) {
  return runner({
    databaseUrl,
    count,
    dir: fileURLToPath(new URL("./migrations", import.meta.url)),
    schema: "app",
    migrationsSchema: "app_private",
    migrationsTable: "migrations",
    direction: "up",
    checkOrder: true,
    singleTransaction: true,
    // Provisioning owns schema creation; migrations never run as cluster admin.
    createSchema: false,
    createMigrationsSchema: false,
    log: () => {},
    logger: { info() {}, warn() {}, error() {} },
  });
}
