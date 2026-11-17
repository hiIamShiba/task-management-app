import pg from "pg";

export const MIGRATION_ROLE = "task_app_migrator";
export const RUNTIME_ROLE = "task_app_runtime";

export function databaseUrl(value, role) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Invalid database configuration");
  }
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    !url.hostname ||
    !url.username ||
    !url.password ||
    !url.pathname.slice(1) ||
    url.hash ||
    [...url.searchParams.keys()].some((key) => key !== "sslmode")
  ) {
    throw new Error("Invalid database configuration");
  }
  if (role && decodeURIComponent(url.username) !== role)
    throw new Error("Unexpected database role");
  return url;
}

export async function provisionRoles(admin, migrationUrl, runtimeUrl) {
  for (const [role, url] of [
    [MIGRATION_ROLE, migrationUrl],
    [RUNTIME_ROLE, runtimeUrl],
  ]) {
    databaseUrl(url.href, role);
    const exists = await admin.query(
      "SELECT 1 FROM pg_roles WHERE rolname = $1",
      [role],
    );
    // Existing roles are never rotated by tests or repeated provisioning.
    // Only allowlisted identifiers and pg's escaped password literals are interpolated.
    if (!exists.rowCount)
      await admin.query(
        `CREATE ROLE ${role} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD ${pg.escapeLiteral(decodeURIComponent(url.password))}`,
      );
    const {
      rows: [state],
    } = await admin.query(
      "SELECT rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls FROM pg_roles WHERE rolname = $1",
      [role],
    );
    if (Object.values(state).some(Boolean))
      throw new Error("Refusing privileged application role");
    const memberships = await admin.query(
      "SELECT 1 FROM pg_auth_members WHERE member = (SELECT oid FROM pg_roles WHERE rolname = $1)",
      [role],
    );
    if (memberships.rowCount)
      throw new Error("Application roles must not inherit other roles");
  }
}

export async function provisionSchemas(connectionString) {
  const client = new pg.Client({ connectionString });
  try {
    await client.connect();
    await client.query("BEGIN");
    await client.query(
      `CREATE SCHEMA IF NOT EXISTS app AUTHORIZATION ${MIGRATION_ROLE}`,
    );
    await client.query(
      `CREATE SCHEMA IF NOT EXISTS app_private AUTHORIZATION ${MIGRATION_ROLE}`,
    );
    await client.query("REVOKE ALL ON SCHEMA app, app_private FROM PUBLIC");
    await client.query("REVOKE CREATE ON SCHEMA public FROM PUBLIC");
    await client.query(`GRANT USAGE ON SCHEMA app TO ${RUNTIME_ROLE}`);
    await client.query(
      `ALTER DEFAULT PRIVILEGES FOR ROLE ${MIGRATION_ROLE} IN SCHEMA app REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC`,
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    await client.end();
  }
}
