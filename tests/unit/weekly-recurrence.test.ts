import { describe, expect, it } from "vitest";
import { previewRecurrenceDates } from "../../src/recurrence/calendar.ts";
import {
  recurrenceCreateSchema,
  recurrencePatchSchema,
} from "../../src/contracts/recurrence.ts";
import {
  mondayOf,
  nextWeeklyDate,
  type WeeklyRule,
} from "../../src/recurrence/weekly.ts";

const rule = (interval_weeks: number): WeeklyRule => ({
  frequency: "weekly",
  interval_weeks,
  weekdays: [5, 1, 3],
});

describe("weekly recurrence calendar and contracts", () => {
  it.each([
    [1, "2026-11-23", "2026-11-25"],
    [2, "2026-11-30", "2026-12-02"],
    [3, "2026-12-07", "2026-12-09"],
  ])(
    "uses Monday calendar weeks for interval %i",
    (interval, fourth, fifth) => {
      expect(previewRecurrenceDates("2026-11-16", rule(interval))).toEqual([
        "2026-11-16",
        "2026-11-18",
        "2026-11-20",
        fourth,
        fifth,
      ]);
      expect(mondayOf("2026-11-18")).toBe("2026-11-16");
      expect(nextWeeklyDate("2026-11-16", "2026-11-21", rule(interval))).toBe(
        fourth,
      );
    },
  );

  it("skips inactive weeks after a revision and retains the Monday anchor across years", () => {
    const revised = { ...rule(3), weekdays: [7] };
    expect(nextWeeklyDate("2026-12-14", "2027-01-01", revised)).toBe(
      "2027-01-10",
    );
    expect(nextWeeklyDate("9999-12-27", "9999-12-31", revised)).toBeNull();
  });

  it("rejects a mismatched start, malformed days, unsupported patch fields and forward parent references", () => {
    const valid = {
      list_id: "c3a43ef7-041e-4495-850a-863dc4192936",
      template: { title: "Weekly task" },
      start_date: "2026-11-18",
      timezone: "UTC",
      rule: rule(2),
    };
    expect(recurrenceCreateSchema.safeParse(valid).success).toBe(true);
    for (const input of [
      { ...valid, start_date: "2026-11-19" },
      { ...valid, start_date: "2026-11-31" },
      { ...valid, start_date: "0000-01-01" },
      { ...valid, rule: { ...rule(2), weekdays: [] } },
      { ...valid, rule: { ...rule(2), weekdays: [3, 3] } },
      { ...valid, rule: rule(4) },
      {
        ...valid,
        template_subtasks: [{ title: "A", parent_index: 1 }, { title: "B" }],
      },
    ])
      expect(recurrenceCreateSchema.safeParse(input).success).toBe(false);
    for (const input of [
      { timezone: "UTC" },
      { start_date: valid.start_date },
      { frequency: "monthly" },
      { list_id: valid.list_id },
      { template: {} },
      { rule: { ...rule(1), month_days: [2] } },
    ])
      expect(recurrencePatchSchema.safeParse(input).success).toBe(false);
  });
});
