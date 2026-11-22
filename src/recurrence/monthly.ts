import { Temporal } from "temporal-polyfill";

export const missingDayPolicies = ["skip_month", "use_last_day"] as const;
export type MissingDayPolicy = (typeof missingDayPolicies)[number];
export type MonthlyRule = {
  frequency: "monthly";
  month_days: number[];
  missing_day_policy?: MissingDayPolicy;
};

export function requiresMissingDayPolicy(days: readonly number[]) {
  return days.some((day) => day >= 29);
}

function effectiveDays(daysInMonth: number, rule: MonthlyRule) {
  if (!rule.missing_day_policy && requiresMissingDayPolicy(rule.month_days))
    throw new Error("Monthly rule requires a missing-day policy");
  const days =
    rule.missing_day_policy === "use_last_day"
      ? rule.month_days.map((day) => Math.min(day, daysInMonth))
      : rule.month_days.filter((day) => day <= daysInMonth);
  return [...new Set(days)].sort((a, b) => a - b);
}

export function matchesMonthlyDate(start: string, rule: MonthlyRule) {
  const date = Temporal.PlainDate.from(start);
  return effectiveDays(date.daysInMonth, rule).includes(date.day);
}

export function nextMonthlyDate(
  after: string,
  rule: MonthlyRule,
): string | null {
  if (!rule.month_days.length) return null;
  const previous = Temporal.PlainDate.from(after);
  let month = previous.with({ day: 1 });
  while (month.year <= 9999) {
    const sameMonth =
      month.year === previous.year && month.month === previous.month;
    const day = effectiveDays(month.daysInMonth, rule).find(
      (day) => !sameMonth || day > previous.day,
    );
    if (day !== undefined) return month.with({ day }).toString();
    month = month.add({ months: 1 });
  }
  return null;
}
