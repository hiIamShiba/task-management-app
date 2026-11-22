import { describe, expect, it } from "vitest";
import { generateOpenApi } from "../../src/contracts/openapi.ts";
import {
  recurrenceCreateSchema,
  recurrencePatchSchema,
} from "../../src/contracts/recurrence.ts";
import {
  matchesStartDate,
  previewRecurrenceDates,
} from "../../src/recurrence/calendar.ts";
import {
  nextMonthlyDate,
  type MonthlyRule,
} from "../../src/recurrence/monthly.ts";

const skip: MonthlyRule = {
  frequency: "monthly",
  month_days: [31],
  missing_day_policy: "skip_month",
};
const lastDay: MonthlyRule = {
  frequency: "monthly",
  month_days: [31],
  missing_day_policy: "use_last_day",
};
const collide: MonthlyRule = { ...lastDay, month_days: [31, 29, 30] };

describe("monthly calendar and recurrence contracts", () => {
  it.each([
    [2027, [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]],
    [2028, [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]],
  ])("uses actual month lengths across all months of %i", (year, lengths) => {
    for (const [index, length] of lengths.entries()) {
      const month = String(index + 1).padStart(2, "0");
      const first = `${year}-${month}-01`;
      const final = `${year}-${month}-${length}`;
      expect(nextMonthlyDate(first, lastDay)).toBe(final);
      expect(matchesStartDate(final, lastDay)).toBe(true);
      expect(matchesStartDate(final, skip)).toBe(length === 31);
      const next31 = nextMonthlyDate(first, skip);
      expect(next31?.slice(0, 7) === first.slice(0, 7)).toBe(length === 31);
    }
  });

  it("deduplicates February and 30-day collisions and keeps existing dates in a short month under skip", () => {
    expect(previewRecurrenceDates("2027-01-31", collide)).toEqual([
      "2027-01-31",
      "2027-02-28",
      "2027-03-29",
      "2027-03-30",
      "2027-03-31",
    ]);
    expect(previewRecurrenceDates("2027-03-31", collide)).toEqual([
      "2027-03-31",
      "2027-04-29",
      "2027-04-30",
      "2027-05-29",
      "2027-05-30",
    ]);
    expect(previewRecurrenceDates("2028-01-31", collide)).toEqual([
      "2028-01-31",
      "2028-02-29",
      "2028-03-29",
      "2028-03-30",
      "2028-03-31",
    ]);
    expect(
      previewRecurrenceDates("2027-03-31", { ...skip, month_days: [31, 30] }),
    ).toEqual([
      "2027-03-31",
      "2027-04-30",
      "2027-05-30",
      "2027-05-31",
      "2027-06-30",
    ]);
    expect(nextMonthlyDate("9999-12-31", collide)).toBeNull();
  });

  it("requires an explicit policy for high days and a start on a date the rule produces", () => {
    const input = {
      list_id: "c3a43ef7-041e-4495-850a-863dc4192936",
      template: { title: "Monthly task" },
      start_date: "2027-02-28",
      timezone: "UTC",
      rule: collide,
    };
    expect(recurrenceCreateSchema.safeParse(input).success).toBe(true);
    expect(
      recurrenceCreateSchema.safeParse({
        ...input,
        rule: { frequency: "monthly", month_days: [28] },
      }).success,
    ).toBe(true);
    for (const rule of [
      skip,
      { ...lastDay, month_days: [27] },
      { ...lastDay, month_days: [31, 31] },
      { ...lastDay, month_days: [32] },
      { ...lastDay, month_days: [] },
      { ...lastDay, interval_weeks: 1 },
      { ...lastDay, missing_day_policy: null },
    ])
      expect(recurrenceCreateSchema.safeParse({ ...input, rule }).success).toBe(
        false,
      );
    for (const day of [29, 30, 31]) {
      const rule = { frequency: "monthly", month_days: [day] };
      const create = recurrenceCreateSchema.safeParse({ ...input, rule });
      expect(create.error?.issues.map(({ path }) => path)).toContainEqual([
        "rule",
        "missing_day_policy",
      ]);
      const patch = recurrencePatchSchema.safeParse({ rule });
      expect(patch.error?.issues.map(({ path }) => path)).toContainEqual([
        "rule",
        "missing_day_policy",
      ]);
    }
  });

  it("documents both strict rule variants and the policy condition in OpenAPI", () => {
    const match = {
      properties: {
        rule: {
          oneOf: expect.arrayContaining([
            expect.objectContaining({
              additionalProperties: false,
              properties: expect.objectContaining({
                frequency: expect.objectContaining({ const: "weekly" }),
              }),
            }),
            expect.objectContaining({
              additionalProperties: false,
              properties: expect.objectContaining({
                frequency: expect.objectContaining({ const: "monthly" }),
              }),
              allOf: [
                {
                  if: {
                    properties: { month_days: { contains: { minimum: 29 } } },
                  },
                  then: { required: ["missing_day_policy"] },
                },
              ],
            }),
          ]),
        },
      },
    };
    const { schemas } = generateOpenApi().components;
    expect(schemas.RecurrenceCreate).toMatchObject(match);
    expect(schemas.RecurrencePatch).toMatchObject(match);
  });
});
