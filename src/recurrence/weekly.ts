import { Temporal } from "temporal-polyfill";

export type WeeklyRule = {
  frequency: "weekly";
  interval_weeks: number;
  weekdays: number[];
};

export function matchesStartWeekday(startDate: string, rule: WeeklyRule) {
  return rule.weekdays.includes(Temporal.PlainDate.from(startDate).dayOfWeek);
}

export function mondayOf(date: string) {
  const day = Temporal.PlainDate.from(date);
  return day.subtract({ days: day.dayOfWeek - 1 }).toString();
}

export function nextWeeklyDate(
  anchor: string,
  after: string,
  rule: WeeklyRule,
): string | null {
  const monday = Temporal.PlainDate.from(anchor);
  const previous = Temporal.PlainDate.from(after);
  const weeks = Math.floor(monday.until(previous).days / 7);
  const cycle = Math.floor(weeks / rule.interval_weeks) * rule.interval_weeks;
  const weekdays = [...rule.weekdays].sort((a, b) => a - b);
  const week = monday.add({ weeks: cycle });
  const remaining = weekdays.find(
    (day) =>
      Temporal.PlainDate.compare(week.add({ days: day - 1 }), previous) > 0,
  );
  const next = remaining
    ? week.add({ days: remaining - 1 })
    : week.add({ weeks: rule.interval_weeks, days: weekdays[0] - 1 });
  return next.year <= 9999 ? next.toString() : null;
}

export function previewWeeklyDates(
  startDate: string,
  rule: WeeklyRule,
  after?: string,
) {
  const anchor = mondayOf(startDate);
  const dates: string[] = [];
  let date = after ? nextWeeklyDate(anchor, after, rule) : startDate;
  while (date && dates.length < 5) {
    dates.push(date);
    date = nextWeeklyDate(anchor, date, rule);
  }
  return dates;
}
