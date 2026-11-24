import {
  matchesMonthlyDate,
  nextMonthlyDate,
  type MonthlyRule,
} from "./monthly.ts";
import {
  matchesStartWeekday,
  mondayOf,
  nextWeeklyDate,
  type WeeklyRule,
} from "./weekly.ts";

export type RecurrenceRule = WeeklyRule | MonthlyRule;

export function matchesStartDate(start: string, rule: RecurrenceRule) {
  return rule.frequency === "weekly"
    ? matchesStartWeekday(start, rule)
    : matchesMonthlyDate(start, rule);
}

export function recurrenceCalendar(start: string, rule: RecurrenceRule) {
  if (rule.frequency === "monthly")
    return (after: string) => nextMonthlyDate(after, rule);
  const anchor = mondayOf(start);
  return (after: string) => nextWeeklyDate(anchor, after, rule);
}

export function previewRecurrenceDates(
  start: string,
  rule: RecurrenceRule,
  after?: string,
) {
  const next = recurrenceCalendar(start, rule);
  const dates: string[] = [];
  let date = after ? next(after) : start;
  while (date && dates.length < 5) {
    dates.push(date);
    date = next(date);
  }
  return dates;
}
