import { z } from "zod";
import { matchesStartWeekday } from "../recurrence/weekly.ts";
import {
  dateSchema,
  descriptionSchema,
  idSchema,
  prioritySchema,
  taskSchema,
  timeSchema,
  timezoneSchema,
  titleSchema,
  versionSchema,
} from "./resources.ts";

const scheduleDate = dateSchema.refine((value) => !value.startsWith("0000"));
export const weeklyRuleSchema = z.strictObject({
  frequency: z.literal("weekly"),
  interval_weeks: z.int().min(1).max(3),
  weekdays: z
    .array(z.int().min(1).max(7))
    .min(1)
    .max(7)
    .refine((days) => new Set(days).size === days.length)
    .meta({ uniqueItems: true }),
});
const content = {
  title: titleSchema,
  description: descriptionSchema.optional(),
  priority: prioritySchema.optional(),
};
const templateSchema = z.strictObject({
  ...content,
  due_time: timeSchema.nullable().optional(),
});
const subtasksSchema = z
  .array(
    z.strictObject({
      ...content,
      parent_index: z.int().nonnegative().nullable().optional(),
    }),
  )
  .max(100)
  .refine(
    (items) =>
      items.every(
        (item, index) => item.parent_index == null || item.parent_index < index,
      ),
    {
      message: "Each parent_index must refer to an earlier entry in the array.",
    },
  );

export const recurrenceCreateSchema = z
  .strictObject({
    list_id: idSchema,
    template: templateSchema,
    template_subtasks: subtasksSchema.optional(),
    start_date: scheduleDate,
    timezone: timezoneSchema,
    rule: weeklyRuleSchema,
  })
  .refine(
    ({ start_date, rule }) =>
      !scheduleDate.safeParse(start_date).success ||
      matchesStartWeekday(start_date, rule),
    { path: ["start_date"] },
  );

export const recurrencePatchSchema = z
  .strictObject({
    template: templateSchema
      .partial()
      .refine((value) => Object.keys(value).length > 0)
      .meta({ minProperties: 1 })
      .optional(),
    template_subtasks: subtasksSchema.optional(),
    rule: weeklyRuleSchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 0)
  .meta({ minProperties: 1 });

export const recurrenceSeriesSchema = z.strictObject({
  id: idSchema,
  list_id: idSchema,
  template: z.strictObject({
    title: titleSchema,
    description: descriptionSchema,
    priority: prioritySchema,
    due_time: timeSchema.nullable(),
  }),
  template_subtasks: subtasksSchema,
  start_date: scheduleDate,
  timezone: timezoneSchema,
  rule: weeklyRuleSchema,
  last_generated_date: scheduleDate,
  schedule_revision: versionSchema,
  version: versionSchema,
});
export const recurrenceCreatedSchema = z.strictObject({
  series: recurrenceSeriesSchema,
  first_instance: taskSchema,
});

export type RecurrenceCreate = z.infer<typeof recurrenceCreateSchema>;
export type RecurrencePatch = z.infer<typeof recurrencePatchSchema>;
export type RecurrenceSeries = z.infer<typeof recurrenceSeriesSchema>;

export const recurrenceSchemas = {
  RecurrenceCreate: recurrenceCreateSchema,
  RecurrencePatch: recurrencePatchSchema,
  RecurrenceSeries: recurrenceSeriesSchema,
  RecurrenceCreated: recurrenceCreatedSchema,
};
