import "server-only";
import pg from "pg";
import { readServerEnvironment, type ServerEnvironment } from "../env.ts";

export function createPool(environment: ServerEnvironment): pg.Pool {
  const pool = new pg.Pool({
    connectionString: environment.DATABASE_URL,
    max: environment.DB_POOL_MAX,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
    statement_timeout: 15_000,
    lock_timeout: 5_000,
    application_name: "task-app",
  });
  // Unexpected idle-client errors must have a listener; no connection details are logged.
  pool.on("error", () =>
    console.error(JSON.stringify({ code: "DB_IDLE_CONNECTION_ERROR" })),
  );
  return pool;
}

let sharedPool: pg.Pool | undefined;
let ready: Promise<pg.Pool> | undefined;
export function getPool(): Promise<pg.Pool> {
  if (!ready) {
    const pool = createPool(readServerEnvironment());
    sharedPool = pool;
    ready = assertRuntimeRole(pool)
      .then(() => pool)
      .catch(async () => {
        ready = undefined;
        sharedPool = undefined;
        await pool.end();
        throw new Error("Runtime database initialization failed");
      });
  }
  return ready;
}
export async function closePool(): Promise<void> {
  const pool = sharedPool;
  sharedPool = undefined;
  ready = undefined;
  await pool?.end();
}

export async function assertRuntimeRole(pool: pg.Pool): Promise<void> {
  const {
    rows: [role],
  } = await pool.query(`
    SELECT current_user AS name, r.rolsuper, r.rolcreatedb, r.rolcreaterole, r.rolreplication, r.rolbypassrls,
      has_schema_privilege(current_user, 'app', 'CREATE') AS can_create,
      has_schema_privilege(current_user, 'app_private', 'USAGE') AS can_migrate,
      EXISTS(SELECT 1 FROM pg_auth_members WHERE member = r.oid) AS has_membership
    FROM pg_roles r WHERE r.rolname = current_user
  `);
  if (
    !role ||
    role.name !== "task_app_runtime" ||
    Object.entries(role).some(([key, value]) => key !== "name" && value)
  ) {
    throw new Error("Runtime database role is not restricted");
  }
}
