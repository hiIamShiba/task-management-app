import "server-only";
import type { PoolClient } from "pg";
import type { Task, TaskPatch } from "../../contracts/resources.ts";
import { ApiError } from "../api/errors.ts";
import { validateTimezone } from "../db/timezone.ts";
import type { Calendar } from "../ports.ts";

type Deadline = Pick<
  Task,
  "due_date" | "due_time" | "due_timezone" | "due_at_utc"
>;

export async function resolveDeadline(
  db: PoolClient,
  ownerId: string,
  patch: TaskPatch,
  calendar: Calendar,
  current?: Deadline,
): Promise<Deadline> {
  const date =
    patch.due_date === undefined ? (current?.due_date ?? null) : patch.due_date;
  const time =
    patch.due_time === undefined
      ? date
        ? (current?.due_time ?? null)
        : null
      : patch.due_time;
  if (time && !date)
    throw new ApiError("VALIDATION_ERROR", {
      due_time: { message_key: "error.invalidField", params: {} },
    });
  if (!date || !time) {
    if (patch.due_timezone)
      throw new ApiError("VALIDATION_ERROR", {
        due_timezone: { message_key: "error.invalidField", params: {} },
      });
    return {
      due_date: date,
      due_time: null,
      due_timezone: null,
      due_at_utc: null,
    };
  }
  let zone =
    patch.due_timezone === undefined
      ? current?.due_timezone
      : patch.due_timezone;
  if (patch.due_timezone && patch.due_timezone !== current?.due_timezone) {
    zone = await validateTimezone(db, patch.due_timezone, "due_timezone");
  }
  if (!zone) {
    const {
      rows: [owner],
    } = await db.query<{ timezone: string }>(
      "SELECT timezone FROM app.users WHERE id = $1",
      [ownerId],
    );
    zone = owner.timezone;
  }
  if (
    current &&
    date === current.due_date &&
    time === current.due_time &&
    zone === current.due_timezone
  ) {
    return current;
  }
  const instant = calendar.resolve(date, time, zone);
  // PostgreSQL has no ISO year zero, and the API uses four-digit UTC years.
  if (!/^(?!0000)\d{4}-/.test(instant))
    throw new ApiError("VALIDATION_ERROR", {
      due_date: { message_key: "error.invalidField", params: {} },
    });
  return {
    due_date: date,
    due_time: time,
    due_timezone: zone,
    due_at_utc: instant,
  };
}
