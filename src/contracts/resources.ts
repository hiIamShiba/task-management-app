import { z } from "zod";

export const idSchema = z.uuid();
export const versionSchema = z.int().min(1).max(2_147_483_647);
// PostgreSQL text cannot represent NUL or isolated UTF-16 surrogates.
const databaseText = z
  .string()
  .refine((value) => !value.includes("\0") && !/[\uD800-\uDFFF]/u.test(value));
// PostgreSQL length() counts Unicode code points, not UTF-16 code units.
export const titleSchema = z
  .string()
  .trim()
  .pipe(databaseText)
  .refine(
    (value) => Array.from(value).length >= 1 && Array.from(value).length <= 200,
    { message: "error.invalidField" },
  )
  .meta({ minLength: 1, maxLength: 200 });
export const maxDescriptionLength = 10_000;
export function descriptionFits(value: string) {
  return Array.from(value).length <= maxDescriptionLength;
}
export const descriptionSchema = databaseText
  .refine(descriptionFits)
  .meta({ maxLength: maxDescriptionLength })
  .nullable();
export const prioritySchema = z.enum(["low", "medium", "high", "urgent"]);
export const statusSchema = z.enum(["todo", "in_progress", "completed"]);
export const dateSchema = z.iso.date();
export const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const reminderOffsets = [0, 15, 30, 60, 120, 1440] as const;
export const reminderOffsetsSchema = z
  .array(z.literal(reminderOffsets))
  .max(reminderOffsets.length)
  .refine((values) => new Set(values).size === values.length)
  .meta({ uniqueItems: true });
export type ReminderOffset = (typeof reminderOffsets)[number];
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
    description: descriptionSchema,
    priority: prioritySchema,
    status: statusSchema,
    due_date: dateSchema.nullable(),
    due_time: timeSchema.nullable(),
    due_timezone: timezoneSchema.nullable(),
    due_at_utc: instantSchema.nullable(),
    due_boundary_utc: z
      .union([
        instantSchema,
        z.string().regex(/^\+010000-01-01T\d{2}:\d{2}:\d{2}\.000Z$/),
      ])
      .nullable(),
    completed_at: instantSchema.nullable(),
    reminder_offsets_minutes: reminderOffsetsSchema,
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
const taskFields = {
  due_date: dateSchema
    .refine((value) => !value.startsWith("0000"))
    .nullable()
    .optional(),
  due_time: timeSchema.nullable().optional(),
  due_timezone: timezoneSchema.nullable().optional(),
  title: titleSchema,
  description: descriptionSchema.optional(),
  list_id: idSchema.optional(),
  priority: prioritySchema.optional(),
  status: statusSchema.optional(),
  reminder_offsets_minutes: reminderOffsetsSchema.optional(),
};
export const taskCreateSchema = z.strictObject(taskFields);
export const subtaskCreateSchema = taskCreateSchema.omit({
  list_id: true,
  status: true,
});
export const taskPatchSchema = taskCreateSchema
  .extend({ parent_task_id: idSchema.nullable() })
  .partial()
  .refine((value) => Object.keys(value).length > 0)
  .meta({ minProperties: 1 });
export type TaskCreate = z.infer<typeof taskCreateSchema>;
export type SubtaskCreate = z.infer<typeof subtaskCreateSchema>;
export type TaskPatch = z.infer<typeof taskPatchSchema>;
const taskCountSchema = z.int().nonnegative();
export const listSchema = z.strictObject({
  ...common,
  name: titleSchema,
  is_system: z.boolean(),
});
export const listWriteSchema = z.strictObject({ name: titleSchema });
export const countedListSchema = listSchema.extend({
  task_count: taskCountSchema,
});
export const listCollectionSchema = z.strictObject({
  items: z.array(countedListSchema),
});
export type CountedList = z.infer<typeof countedListSchema>;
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
export type TaskPage = z.infer<typeof taskPageSchema>;
export const taskDetailsSchema = z.strictObject({
  task: taskSchema,
  task_count: taskCountSchema,
  subtasks: taskPageSchema,
  recurrence: z
    .strictObject({
      series_id: idSchema,
      active: z.boolean(),
      timezone: timezoneSchema,
    })
    .optional(),
});
export const taskDetailsQuerySchema = pageQuerySchema
  .omit({ cursor: true })
  .extend({ subtask_cursor: pageQuerySchema.shape.cursor });
export const taskDetailsContractSchema = pageContractSchema
  .omit({ cursor: true })
  .extend({ subtask_cursor: pageContractSchema.shape.cursor });
export type TaskDetails = z.infer<typeof taskDetailsSchema>;
export type TaskDetailsQuery = z.infer<typeof taskDetailsQuerySchema>;
export const taskCollectionStatusSchema = z.enum([
  "active",
  "completed",
  "all",
  "todo",
  "in_progress",
]);
export const planningViewSchema = z.enum([
  "today",
  "upcoming",
  "completed",
  "overdue",
]);
export const taskViewSchema = z.enum(["inbox", ...planningViewSchema.options]);
export const taskSortSchema = z.enum(["due_date", "priority", "created_at"]);
const filterDate = dateSchema.refine((value) => !value.startsWith("0000"));
const taskFilterFields = {
  list_id: idSchema.optional(),
  status: taskCollectionStatusSchema.optional(),
  priority: prioritySchema.optional(),
  search: z.string().trim().min(1).max(200).pipe(databaseText).optional(),
  date_from: filterDate.optional(),
  date_to: filterDate.optional(),
  sort: taskSortSchema.optional(),
  order: z.enum(["asc", "desc"]).optional(),
};
function validDateRange({ date_from, date_to }: TaskFilters) {
  return !date_from || !date_to || date_from <= date_to;
}
const taskFilterObject = z.strictObject(taskFilterFields);
export const dashboardContractSchema = taskFilterObject.omit({
  sort: true,
  order: true,
});
export const dashboardQuerySchema = dashboardContractSchema.refine(
  validDateRange,
  { path: ["date_to"] },
);
export type DashboardQuery = z.infer<typeof dashboardQuerySchema>;
export const dashboardCountsSchema = z.strictObject({
  active: taskCountSchema,
  completed: taskCountSchema,
  overdue: taskCountSchema,
});
export type DashboardCounts = z.infer<typeof dashboardCountsSchema>;
export type TaskFilters = z.infer<typeof taskFilterObject>;
export const taskFiltersSchema = taskFilterObject.refine(validDateRange, {
  path: ["date_to"],
});
const taskCollectionScope = {
  ...taskFilterFields,
  view: taskViewSchema.optional(),
  include_parent_titles: z.literal("true").optional(),
};
export const taskCollectionQuerySchema = pageQuerySchema
  .extend(taskCollectionScope)
  .refine(validDateRange, { path: ["date_to"] })
  .refine(({ list_id, view }) => !(list_id && view === "inbox"), {
    path: ["list_id"],
  });
export const taskCollectionContractSchema =
  pageContractSchema.extend(taskCollectionScope);
export type TaskCollectionQuery = z.infer<typeof taskCollectionQuerySchema>;
export type PlanningView = z.infer<typeof planningViewSchema>;
export const taskCollectionPageSchema = taskPageSchema.extend({
  total_count: taskCountSchema.optional(),
  parent_titles: z.record(idSchema, titleSchema).optional(),
});
export type TaskCollectionPage = z.infer<typeof taskCollectionPageSchema>;

export const schemas = {
  DashboardCounts: dashboardCountsSchema,
  Task: taskSchema,
  TaskCreate: taskCreateSchema,
  SubtaskCreate: subtaskCreateSchema,
  TaskPatch: taskPatchSchema,
  TaskTitlePatch: taskTitlePatchSchema,
  TaskList: listSchema,
  CountedTaskList: countedListSchema,
  TaskListWrite: listWriteSchema,
  TaskListCollection: listCollectionSchema,
  TaskDetails: taskDetailsSchema,
  TaskDetailsQuery: taskDetailsContractSchema,
  NotificationPreferences: preferencesSchema,
  PageQuery: pageContractSchema,
  TaskPage: taskPageSchema,
  TaskCollectionPage: taskCollectionPageSchema,
  TaskCollectionQuery: taskCollectionContractSchema,
};
