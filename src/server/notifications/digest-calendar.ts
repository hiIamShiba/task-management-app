import "server-only";
import { Temporal } from "temporal-polyfill";
import { calendar } from "../calendar.ts";

export function digestCalendar(now: Date, time: string, timezone: string) {
  const date = calendar.localDate(now.toISOString(), timezone);
  return {
    date,
    sunday: digestSunday(date),
    scheduledAt: calendar.resolve(date, time, timezone),
    expiresAt: calendar.endOfDate(date, timezone),
  };
}

export function digestSunday(date: string) {
  const local = Temporal.PlainDate.from(date);
  return local.add({ days: 7 - local.dayOfWeek }).toString();
}
