import "server-only";
import type { Pool, PoolClient } from "pg";
import { ApiError } from "../api/errors.ts";

export async function readOwnerTimezone(
  db: Pool | PoolClient,
  ownerId: string,
) {
  const {
    rows: [owner],
  } = await db.query<{ timezone: string }>(
    "SELECT timezone FROM app.users WHERE id = $1",
    [ownerId],
  );
  if (!owner) throw new ApiError("NOT_FOUND");
  return owner.timezone;
}

export async function validateTimezone(
  db: Pool | PoolClient,
  timezone: string,
  field = "timezone",
): Promise<string> {
  const {
    rows: [zone],
  } = await db.query<{ name: string }>(
    `
    SELECT name FROM pg_catalog.pg_timezone_names
    WHERE lower(name) = lower($1) ORDER BY name = $1 DESC LIMIT 1`,
    [timezone],
  );
  if (!zone)
    throw new ApiError("VALIDATION_ERROR", {
      [field]: { message_key: "error.invalidField", params: {} },
    });
  return zone.name;
}
