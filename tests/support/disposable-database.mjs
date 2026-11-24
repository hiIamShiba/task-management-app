import { randomUUID } from "node:crypto";
import pg from "pg";
import {
  databaseUrl,
  MIGRATION_ROLE,
  RUNTIME_ROLE,
  provisionRoles,
  provisionSchemas,
} from "../../database/provision.mjs";
import { migrate } from "../../database/migrate.mjs";

// There is deliberately no reset/truncate/drop-existing-database API.
export function testConfiguration(env) {
  if (env.NODE_ENV !== "test")
    throw new Error("Disposable database requires NODE_ENV=test");
  const admin = databaseUrl(env.TEST_DATABASE_ADMIN_URL);
  const migration = databaseUrl(env.MIGRATION_DATABASE_URL, MIGRATION_ROLE);
  const runtime = databaseUrl(env.DATABASE_URL, RUNTIME_ROLE);
  if (
    admin.pathname !== "/postgres" ||
    !["localhost", "127.0.0.1", "[::1]"].includes(admin.hostname) ||
    [admin, migration, runtime].some(
      (url) => url.host !== admin.host || url.search || url.hash,
    )
  ) {
    throw new Error(
      "Tests require explicit local admin maintenance database and matching local role URLs",
    );
  }
  return { admin, migration, runtime };
}

export async function createDisposableDatabase(env, migrationCount) {
  const config = testConfiguration(env);
  // No caller can select this name. CREATE DATABASE refuses a preexisting name.
  const name = `task_app_test_${randomUUID().replaceAll("-", "")}`;
  const admin = new pg.Client({ connectionString: config.admin.href });
  let created = false;
  let pool;
  const connections = new Set();
  try {
    await admin.connect();
    await provisionRoles(admin, config.migration, config.runtime);
    await admin.query(`CREATE DATABASE ${name} OWNER ${MIGRATION_ROLE}`);
    created = true;
    await admin.query(`REVOKE CONNECT ON DATABASE ${name} FROM PUBLIC`);
    await admin.query(
      `GRANT CONNECT ON DATABASE ${name} TO ${MIGRATION_ROLE}, ${RUNTIME_ROLE}`,
    );
    const migrationUrl = new URL(config.migration);
    migrationUrl.pathname = `/${name}`;
    const runtimeUrl = new URL(config.runtime);
    runtimeUrl.pathname = `/${name}`;
    const schemaAdminUrl = new URL(config.admin);
    schemaAdminUrl.pathname = `/${name}`;
    await provisionSchemas(schemaAdminUrl.href);
    const migrations = await migrate(migrationUrl.href, migrationCount);
    pool = new pg.Pool({
      connectionString: runtimeUrl.href,
      max: 5,
      connectionTimeoutMillis: 5000,
      statement_timeout: 10000,
      lock_timeout: 5000,
    });
    pool.on("connect", (client) => {
      const ended = new Promise((resolve) => client.once("end", resolve));
      connections.add(ended);
      void ended.then(() => connections.delete(ended));
    });
    return {
      name,
      pool,
      migrationUrl: migrationUrl.href,
      runtimeUrl: runtimeUrl.href,
      applied: migrations.length,
      async dispose() {
        await pool.end();
        // pg-pool can finish before the sockets have disconnected on the server.
        await Promise.all(connections);
        await dropCreatedDatabase();
        await admin.end();
      },
    };
  } catch (error) {
    await pool?.end().catch(() => {});
    if (created) await dropCreatedDatabase();
    await admin.end();
    throw error;
  }
  async function dropCreatedDatabase() {
    if (!created || !/^task_app_test_[a-f0-9]{32}$/.test(name))
      throw new Error("Refusing database cleanup");
    await admin.query(`DROP DATABASE ${name} WITH (FORCE)`);
    created = false;
  }
}
