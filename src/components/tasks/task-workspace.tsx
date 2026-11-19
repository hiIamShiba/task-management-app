import { notFound } from "next/navigation";
import { Workspace } from "@/components/account/workspace";
import { idSchema } from "@/contracts/resources";
import { ApiError } from "@/server/api/errors";
import { requirePageSession } from "@/server/auth/page-session";
import { loadTaskWorkspace } from "@/server/services/workspace";
import { systemClock } from "@/server/ports";
import { TaskBoard } from "./task-board";

function missingResource(error: unknown): never {
  if (error instanceof ApiError && error.code === "NOT_FOUND") notFound();
  throw error;
}

export async function TaskWorkspace({
  kind,
  id,
  completed = false,
}: {
  kind: "inbox" | "lists" | "tasks";
  id?: string;
  completed?: boolean;
}) {
  const { user } = await requirePageSession(
    id ? `/app/${kind}/${id}` : "/app/inbox",
  );
  const parsed = id === undefined ? undefined : idSchema.safeParse(id);
  if (parsed && !parsed.success) notFound();

  const { lists, list, details, showCompleted, page } = await loadTaskWorkspace(
    user.id,
    kind,
    id,
    completed,
  ).catch(missingResource);
  return (
    <Workspace
      user={user}
      view={list.is_system ? "inbox" : list.id}
      lists={lists}
    >
      <TaskBoard
        key={`${list.id}:${showCompleted}:${details?.task.id ?? ""}`}
        list={list}
        lists={lists}
        timezone={user.timezone}
        asOf={systemClock.now().getTime()}
        initialPage={{
          items: page.items.map(
            ({
              id,
              title,
              priority,
              status,
              version,
              due_date,
              due_timezone,
              due_at_utc,
              due_boundary_utc,
            }) => ({
              id,
              title,
              priority,
              status,
              version,
              due_date,
              due_timezone,
              due_at_utc,
              due_boundary_utc,
            }),
          ),
          next_cursor: page.next_cursor,
        }}
        completed={showCompleted}
        initialDetails={details}
      />
    </Workspace>
  );
}
