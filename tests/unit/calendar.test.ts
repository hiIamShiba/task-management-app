import { describe, expect, it } from "vitest";
import { calendar } from "../../src/server/calendar.ts";

describe("deadline calendar", () => {
  it.each([
    ["America/New_York", "2027-03-14", "02:30", "07:00"],
    ["America/New_York", "2027-11-07", "01:30", "05:30"],
    ["Europe/Berlin", "2027-03-28", "02:30", "01:00"],
    ["Europe/Berlin", "2027-10-31", "02:30", "00:30"],
  ])("resolves %s %s %s to %s UTC", (zone, date, time, utc) => {
    expect(calendar.resolve(date, time, zone)).toBe(`${date}T${utc}:00.000Z`);
  });
  it("ends a Vietnam calendar date at the first instant of the next date", () => {
    const zone = "Asia/Ho_Chi_Minh";
    const boundary = calendar.endOfDate("2026-11-17", zone);
    expect(boundary).toBe("2026-11-17T17:00:00.000Z");
    expect(calendar.localDate("2026-11-17T16:59:59.999Z", zone)).toBe(
      "2026-11-17",
    );
    expect(calendar.localDate(boundary, zone)).toBe("2026-11-18");
  });
  it("handles a skipped date and a 23-hour day", () => {
    expect(calendar.endOfDate("2011-12-29", "Pacific/Apia")).toBe(
      "2011-12-30T10:00:00.000Z",
    );
    expect(calendar.endOfDate("2027-03-14", "America/New_York")).toBe(
      "2027-03-15T04:00:00.000Z",
    );
  });
});
