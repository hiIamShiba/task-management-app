import pg from "pg";
import { migrate } from "../database/migrate.mjs";
import {
  requireMatchingDatabaseTargets,
  migrationUrl,
} from "../database/migration-config.mjs";
import {
  databaseUrl,
  MIGRATION_ROLE,
  RUNTIME_ROLE,
  provisionRoles,
  provisionSchemas,
} from "../database/provision.mjs";

try {
  const operation = process.argv[2];
  if (operation === "provision") {
    if (process.env.NODE_ENV === "production")
      throw new Error("Local provisioning is disabled in production");
    const migration = databaseUrl(
      process.env.MIGRATION_DATABASE_URL,
      MIGRATION_ROLE,
    );
    const runtime = databaseUrl(process.env.DATABASE_URL, RUNTIME_ROLE);
    requireMatchingDatabaseTargets(migration, runtime);
    if (!["localhost", "127.0.0.1", "[::1]"].includes(migration.hostname))
      throw new Error("Local provisioning requires localhost");
    const adminUrl = new URL(migration);
    adminUrl.username = process.env.POSTGRES_USER;
    adminUrl.password = process.env.POSTGRES_PASSWORD;
    const admin = new pg.Client({ connectionString: adminUrl.href });
    try {
      await admin.connect();
      await provisionRoles(admin, migration, runtime);
    } finally {
      await admin.end();
    }
    await provisionSchemas(adminUrl.href);
    console.log("Local migration/runtime roles and schemas ready.");
  } else if (operation === "migrate") {
    const result = await migrate(migrationUrl(process.env).href);
    console.log(`Applied ${result.length} migration(s).`);
  } else throw new Error("Expected provision or migrate");
} catch {
  // Driver errors can include connection URLs and SQL values. Never dump them.
  console.error(
    "Database setup failed. Check role URLs, local service, and database/README.md.",
  );
  process.exitCode = 1;
}
