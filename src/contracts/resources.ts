import { z } from "zod";

export const idSchema = z.uuid();
export const versionSchema = z.int().min(1).max(2_147_483_647);
// PostgreSQL length() counts Unicode code points, not UTF-16 code units.
export const titleSchema = z
  .string()
  .trim()
  .refine(
    (value) => Array.from(value).length >= 1 && Array.from(value).length <= 200,
    { message: "error.invalidField" },
  )
  .meta({ minLength: 1, maxLength: 200 });
export const prioritySchema = z.enum(["low", "medium", "high", "urgent"]);
export const statusSchema = z.enum(["todo", "in_progress", "completed"]);
export const dateSchema = z.iso.date();
export const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const timezoneSchema = z
  .string()
  .min(1)
  .max(100)
  .refine((value) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: value });
      return !/^[+-]/.test(value);
    } catch {
      return false;
    }
  });
export const instantSchema = z.iso.datetime();
const common = {
  id: idSchema,
  version: versionSchema,
  created_at: instantSchema,
  updated_at: instantSchema,
};
export const taskSchema = z
  .strictObject({
    ...common,
    list_id: idSchema,
    parent_task_id: idSchema.nullable(),
    title: titleSchema,
    description: z
      .string()
      .refine((value) => Array.from(value).length <= 10_000)
      .meta({ maxLength: 10000 })
      .nullable(),
    priority: prioritySchema,
    status: statusSchema,
    due_date: dateSchema.nullable(),
    due_time: timeSchema.nullable(),
    due_timezone: timezoneSchema.nullable(),
    due_at_utc: instantSchema.nullable(),
    completed_at: instantSchema.nullable(),
  })
  .superRefine((task, context) => {
    const invalidDue =
      task.due_time === null
        ? task.due_timezone !== null || task.due_at_utc !== null
        : task.due_date === null ||
          task.due_timezone === null ||
          task.due_at_utc === null;
    if (invalidDue)
      context.addIssue({
        code: "custom",
        path: ["due_time"],
        message: "error.invalidField",
      });
    if ((task.status === "completed") !== (task.completed_at !== null)) {
      context.addIssue({
        code: "custom",
        path: ["status"],
        message: "error.invalidField",
      });
    }
  })
  // Zod custom refinements do not serialize themselves; mirror cross-field wire rules.
  .meta({
    allOf: [
      {
        if: { properties: { due_time: { type: "null" } } },
        then: {
          properties: {
            due_timezone: { type: "null" },
            due_at_utc: { type: "null" },
          },
        },
        else: {
          properties: {
            due_date: { type: "string" },
            due_timezone: { type: "string" },
            due_at_utc: { type: "string" },
          },
        },
      },
      {
        if: { properties: { status: { const: "completed" } } },
        then: { properties: { completed_at: { type: "string" } } },
        else: { properties: { completed_at: { type: "null" } } },
      },
    ],
  });
export type Task = z.infer<typeof taskSchema>;
export const taskTitlePatchSchema = z.strictObject({ title: titleSchema });
export const listSchema = z.strictObject({
  ...common,
  name: titleSchema,
  is_system: z.boolean(),
});
export const preferencesSchema = z.strictObject({
  version: versionSchema,
  daily_summary_enabled: z.boolean(),
  daily_summary_local_time: timeSchema,
});

export const pageQuerySchema = z.strictObject({
  limit: z
    .string()
    .regex(/^[1-9]\d{0,2}$/)
    .pipe(z.coerce.number<string>().int().min(1).max(100))
    .default(50),
  cursor: z.string().min(1).max(4096).optional(),
});
// Separate wire schema keeps generated OpenAPI free of coercion/default ambiguity.
export const pageContractSchema = z.strictObject({
  limit: z.int().min(1).max(100).default(50),
  cursor: z.string().min(1).max(4096).optional(),
});
export const taskPageSchema = z.strictObject({
  items: z.array(taskSchema).max(100),
  next_cursor: z.string().nullable(),
});

export const schemas = {
  Task: taskSchema,
  TaskTitlePatch: taskTitlePatchSchema,
  TaskList: listSchema,
  NotificationPreferences: preferencesSchema,
  PageQuery: pageContractSchema,
  TaskPage: taskPageSchema,
};
