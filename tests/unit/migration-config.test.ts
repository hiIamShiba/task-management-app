import { describe, expect, it } from "vitest";
import { migrationUrl } from "../../database/migration-config.mjs";

const target = "postgresql://db.example.test:5432/tasks";
const connection =
  "postgresql://task_app_migrator:fixture@db.example.test:5432/tasks";
const production = {
  NODE_ENV: "production",
  MIGRATION_DATABASE_URL: `${connection}?sslmode=verify-full`,
  MIGRATION_DATABASE_TARGET: target,
};

describe("migration connection configuration", () => {
  it.each(["verify-full", "verify-ca"])(
    "accepts %s with only the migration credentials",
    (mode) => {
      const env = {
        ...production,
        MIGRATION_DATABASE_URL: `${connection}?sslmode=${mode}`,
      };
      expect(migrationUrl(env).href).toBe(env.MIGRATION_DATABASE_URL);
    },
  );

  it.each([
    "",
    "?sslmode=disable",
    "?sslmode=require",
    "?sslmode=verify-full&sslmode=disable",
  ])("rejects unsafe production TLS settings (%s)", (query) => {
    expect(() =>
      migrationUrl({
        ...production,
        MIGRATION_DATABASE_URL: connection + query,
      }),
    ).toThrow();
  });

  it("rejects verification disabled by the process environment", () => {
    expect(() =>
      migrationUrl({ ...production, NODE_TLS_REJECT_UNAUTHORIZED: "0" }),
    ).toThrow("verified TLS");
  });

  it.each([
    undefined,
    target.replace("db.example.test", "other.example.test"),
    target.replace("5432", "5433"),
    `${target}_other`,
    connection,
  ])("rejects a missing, mismatched, or credentialed target (%s)", (value) => {
    expect(() =>
      migrationUrl({ ...production, MIGRATION_DATABASE_TARGET: value }),
    ).toThrow();
  });

  it("checks the role and disallows alternate connection targets in the query", () => {
    for (const url of [
      production.MIGRATION_DATABASE_URL.replace(
        "task_app_migrator",
        "postgres",
      ),
      `${production.MIGRATION_DATABASE_URL}&host=other.example.test`,
    ]) {
      expect(() =>
        migrationUrl({ ...production, MIGRATION_DATABASE_URL: url }),
      ).toThrow();
    }
  });

  it("supports local migrations without TLS and compares the runtime target when configured", () => {
    const local = {
      NODE_ENV: "development",
      MIGRATION_DATABASE_URL:
        "postgresql://task_app_migrator:fixture@localhost:5433/tasks",
      DATABASE_URL:
        "postgresql://task_app_runtime:fixture@localhost:5433/tasks",
    };
    expect(migrationUrl(local).href).toBe(local.MIGRATION_DATABASE_URL);
    expect(() =>
      migrationUrl({ ...local, DATABASE_URL: `${local.DATABASE_URL}_other` }),
    ).toThrow("Database targets must match");
  });
});
