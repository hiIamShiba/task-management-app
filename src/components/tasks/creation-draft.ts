import { useMemo, useSyncExternalStore } from "react";
import { z } from "zod";
import {
  idSchema,
  prioritySchema,
  reminderOffsetsSchema,
  statusSchema,
} from "@/contracts/resources";
import { missingDayPolicies } from "@/recurrence/monthly";
import type { TaskDraft } from "./task-fields";

const repeatDraft = z.object({
  selection: z.enum(["none", "weekly", "monthly"]),
  timezone: z.string(),
  weekly: z.object({
    frequency: z.literal("weekly"),
    interval_weeks: z.int().min(1).max(3),
    weekdays: z.array(z.int().min(1).max(7)).max(7),
  }),
  monthly: z.object({
    frequency: z.literal("monthly"),
    month_days: z.array(z.int().min(1).max(31)).max(31),
    missing_day_policy: z.enum(missingDayPolicies).optional(),
  }),
  subtasks: z
    .array(
      z.object({
        key: z.int().nonnegative(),
        item: z.object({
          title: z.string(),
          description: z.string().nullable().optional(),
          priority: prioritySchema.optional(),
          parent_index: z.int().nonnegative().nullable().optional(),
        }),
      }),
    )
    .max(100),
});

export type RepeatDraft = z.infer<typeof repeatDraft>;
export type FullTaskDraft = TaskDraft & { repeat?: RepeatDraft };

export type CreationDraft =
  { mode: "full"; draft: FullTaskDraft } | { mode: "quick"; title: string };

const key = "workspace.creationDraft.v1";
const savedDraft = z.object({
  owner: idSchema,
  path: z.string(),
  entry: z.discriminatedUnion("mode", [
    z.object({ mode: z.literal("quick"), title: z.string() }),
    z.object({
      mode: z.literal("full"),
      draft: z.object({
        title: z.string(),
        description: z.string(),
        list_id: idSchema,
        priority: prioritySchema,
        status: statusSchema,
        due_date: z.string(),
        due_time: z.string(),
        reminders: reminderOffsetsSchema,
        repeat: repeatDraft.optional(),
      }),
    }),
  ]),
});

export function saveCreationDraft(owner: string, entry: CreationDraft) {
  try {
    sessionStorage.setItem(
      key,
      JSON.stringify({ owner, path: location.pathname, entry }),
    );
  } catch {
    // Browsers that disable storage can still return to sign-in.
  }
}

function snapshot() {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}
const serverSnapshot = () => null;
function subscribe(update: () => void) {
  window.addEventListener(key, update);
  return () => window.removeEventListener(key, update);
}
export function clearCreationDraft() {
  try {
    sessionStorage.removeItem(key);
  } catch {
    return;
  }
  window.dispatchEvent(new Event(key));
}
function parseDraft(raw: string | null, owner: string, path: string) {
  if (!raw) return;
  try {
    const result = savedDraft.safeParse(JSON.parse(raw));
    if (
      result.success &&
      result.data.owner === owner &&
      result.data.path === path
    )
      return result.data.entry;
  } catch {
    /* Ignore malformed drafts. */
  }
}
export function discardUnmatchedDraft(owner: string, path: string) {
  const raw = snapshot();
  if (raw && !parseDraft(raw, owner, path)) clearCreationDraft();
}
export function useCreationDraft(owner: string) {
  const raw = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  return useMemo(
    () => (raw ? parseDraft(raw, owner, location.pathname) : undefined),
    [raw, owner],
  );
}
