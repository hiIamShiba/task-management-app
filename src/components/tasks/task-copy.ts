import type { CountedList, Task } from "@/contracts/resources";
import type { MessageKey } from "@/messages/catalog";

export const statusKeys = {
  todo: "status.todo",
  in_progress: "status.inProgress",
  completed: "status.completed",
} satisfies Record<Task["status"], MessageKey>;

export function listHref(list: Pick<CountedList, "id" | "is_system">) {
  return list.is_system ? "/app/inbox" : `/app/lists/${list.id}`;
}

export function taskTitleError(title: string): MessageKey | undefined {
  if (!title.trim()) return "validation.titleRequired";
  if (Array.from(title.trim()).length > 200) return "validation.titleTooLong";
}
