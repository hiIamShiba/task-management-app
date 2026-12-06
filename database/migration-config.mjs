import { databaseUrl, MIGRATION_ROLE, RUNTIME_ROLE } from "./provision.mjs";

export function requireMatchingDatabaseTargets(migration, expected) {
  if (
    migration.host !== expected.host ||
    migration.pathname !== expected.pathname
  )
    throw new Error("Database targets must match");
}

export function migrationUrl(env) {
  const migration = databaseUrl(env.MIGRATION_DATABASE_URL, MIGRATION_ROLE);
  const sslModes = migration.searchParams.getAll("sslmode");
  if (sslModes.length > 1)
    throw new Error("Migration database SSL mode must be unambiguous");

  const production = env.NODE_ENV === "production";
  if (
    production &&
    (!["verify-full", "verify-ca"].includes(sslModes[0]) ||
      env.NODE_TLS_REJECT_UNAUTHORIZED === "0")
  ) {
    throw new Error("Production database migrations require verified TLS");
  }

  if (production || env.MIGRATION_DATABASE_TARGET !== undefined) {
    const expected = URL.parse(env.MIGRATION_DATABASE_TARGET ?? "");
    if (
      !expected ||
      !["postgres:", "postgresql:"].includes(expected.protocol) ||
      !expected.hostname ||
      !expected.pathname.slice(1) ||
      expected.username ||
      expected.password ||
      expected.search ||
      expected.hash
    )
      throw new Error("Expected a credential-free migration database target");
    requireMatchingDatabaseTargets(migration, expected);
  }

  if (!production && env.DATABASE_URL) {
    requireMatchingDatabaseTargets(
      migration,
      databaseUrl(env.DATABASE_URL, RUNTIME_ROLE),
    );
  }
  return migration;
}
