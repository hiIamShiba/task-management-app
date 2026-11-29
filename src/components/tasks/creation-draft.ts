import { useMemo, useSyncExternalStore } from "react";
import { z } from "zod";
import {
  idSchema,
  prioritySchema,
  reminderOffsetsSchema,
  statusSchema,
} from "@/contracts/resources";
import type { TaskDraft } from "./task-fields";

export type CreationDraft =
  { mode: "full"; draft: TaskDraft } | { mode: "quick"; title: string };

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
