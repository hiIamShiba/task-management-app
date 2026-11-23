import { describe, expect, it } from "vitest";
import { digestCalendar } from "../../src/server/notifications/digest-calendar.ts";

describe("Daily Summary calendar", () => {
  it("uses the owner's local date and ends the Sunday summary at local midnight", () => {
    expect(
      digestCalendar(
        new Date("2026-11-21T23:01:00Z"),
        "06:00",
        "Asia/Ho_Chi_Minh",
      ),
    ).toEqual({
      date: "2026-11-22",
      sunday: "2026-11-22",
      scheduledAt: "2026-11-21T23:00:00.000Z",
      expiresAt: "2026-11-22T17:00:00.000Z",
    });
  });

  it("moves a skipped time to the first valid instant and uses the earlier overlap", () => {
    expect(
      digestCalendar(
        new Date("2027-03-14T06:00:00Z"),
        "02:30",
        "America/New_York",
      ).scheduledAt,
    ).toBe("2027-03-14T07:00:00.000Z");
    expect(
      digestCalendar(
        new Date("2027-11-07T04:00:00Z"),
        "01:30",
        "America/New_York",
      ).scheduledAt,
    ).toBe("2027-11-07T05:30:00.000Z");
  });
});
