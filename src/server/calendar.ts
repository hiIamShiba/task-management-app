import "server-only";
import { Temporal } from "temporal-polyfill";
import type { Calendar } from "./ports.ts";

export const calendar: Calendar = {
  localDate(instant, zone) {
    return Temporal.Instant.from(instant)
      .toZonedDateTimeISO(zone)
      .toPlainDate()
      .toString();
  },
  resolve(date, time, zone) {
    const wall = Temporal.PlainDateTime.from(`${date}T${time}`);
    const earlier = wall.toZonedDateTime(zone, { disambiguation: "earlier" });
    // Earlier round-trips in an overlap. In a gap it lands before the jump.
    const resolved = earlier.toPlainDateTime().equals(wall)
      ? earlier
      : earlier.getTimeZoneTransition("next");
    if (!resolved)
      throw new Error("Missing timezone transition for skipped local time");
    return resolved.toInstant().toString({ fractionalSecondDigits: 3 });
  },
  endOfDate(date, zone) {
    const tomorrow = Temporal.PlainDate.from(date).add({ days: 1 });
    return tomorrow
      .toZonedDateTime(zone)
      .toInstant()
      .toString({ fractionalSecondDigits: 3 });
  },
};
