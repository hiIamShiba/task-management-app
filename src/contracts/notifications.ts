import { z } from "zod";
import {
  dateSchema,
  idSchema,
  instantSchema,
  pageContractSchema,
  pageQuerySchema,
  preferencesSchema,
  prioritySchema,
  timeSchema,
  timezoneSchema,
} from "./resources.ts";

const preferenceFields = preferencesSchema.omit({ version: true }).extend({
  daily_summary_push_enabled: z.boolean(),
});
export const notificationPreferencesSchema = preferencesSchema.extend({
  daily_summary_push_enabled: z.boolean(),
  timezone: timezoneSchema,
});
export const notificationPreferencesPatchSchema = preferenceFields
  .partial()
  .refine((value) => Object.keys(value).length > 0);

const summaryTaskSchema = z.strictObject({
  id: idSchema,
  title: z.string(),
  priority: prioritySchema,
  due_date: dateSchema,
  due_time: timeSchema.nullable(),
});
const summaryGroupSchema = z.strictObject({
  total: z.int().nonnegative(),
  tasks: z.array(summaryTaskSchema).max(25),
});
export const notificationSchema = z.strictObject({
  id: idSchema,
  kind: z.literal("digest"),
  local_date: dateSchema,
  created_at: instantSchema,
  read_at: instantSchema.nullable(),
  today: summaryGroupSchema,
  this_week: summaryGroupSchema,
});
export const notificationsQuerySchema = pageQuerySchema.extend({
  limit: pageQuerySchema.shape.limit.unwrap().default(20),
});
export const notificationsQueryContract = pageContractSchema.extend({
  limit: z.int().min(1).max(100).default(20),
});
export const notificationsPageSchema = z.strictObject({
  items: z.array(notificationSchema).max(100),
  next_cursor: z.string().nullable(),
});
const detailPageSchema = z.int().min(1).max(85_000_000);
export const notificationDetailsQuerySchema = z
  .strictObject({
    group: z.enum(["today", "this_week"]).optional(),
    page: z
      .string()
      .regex(/^[1-9]\d{0,7}$/)
      .pipe(z.coerce.number<string>().pipe(detailPageSchema))
      .optional(),
  })
  .refine(({ group, page }) => !page || !!group);
export const notificationDetailsQueryContract = z.strictObject({
  group: notificationDetailsQuerySchema.shape.group,
  page: detailPageSchema.optional(),
});
export const notificationReadSchema = z.strictObject({ read: z.literal(true) });
export const notificationReadResultSchema = z.strictObject({
  read_at: instantSchema,
});

export type NotificationPreferences = z.infer<
  typeof notificationPreferencesSchema
>;
export type NotificationSummary = z.infer<typeof notificationSchema>;
export type NotificationGroup = "today" | "this_week";
export type NotificationDetailsQuery = z.infer<
  typeof notificationDetailsQuerySchema
>;

export const notificationSchemas = {
  NotificationPreferences: notificationPreferencesSchema,
  NotificationPreferencesPatch: notificationPreferencesPatchSchema,
  NotificationSummary: notificationSchema,
  NotificationPage: notificationsPageSchema,
  NotificationRead: notificationReadSchema,
  NotificationReadResult: notificationReadResultSchema,
};
