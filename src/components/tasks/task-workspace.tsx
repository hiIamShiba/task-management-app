import { notFound } from "next/navigation";
import { Workspace } from "@/components/account/workspace";
import { idSchema } from "@/contracts/resources";
import { ApiError } from "@/server/api/errors";
import { readAuthConfig } from "@/server/auth/config";
import { requirePageSession } from "@/server/auth/page-session";
import { getPool } from "@/server/db/pool";
import { createListService } from "@/server/services/lists";
import { createTaskService } from "@/server/services/tasks";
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

  const pool = await getPool();
  const taskService = createTaskService(pool);
  const [collection, details] = await Promise.all([
    createListService(pool).collection(user.id),
    kind === "tasks" && id ? taskService.details(user.id, id) : undefined,
  ]).catch(missingResource);
  const listId = kind === "lists" ? id?.toLowerCase() : details?.task.list_id;
  const list = collection.items.find((item) =>
    listId ? item.id === listId : item.is_system,
  );
  if (!list) notFound();
  const showCompleted = completed || details?.task.status === "completed";
  const page = await taskService
    .collection(
      user.id,
      {
        list_id: list.id,
        status: showCompleted ? "completed" : "active",
        limit: 50,
      },
      readAuthConfig().secret,
    )
    .catch(missingResource);
  return (
    <Workspace
      user={user}
      view={list.is_system ? "inbox" : list.id}
      lists={collection.items}
    >
      <TaskBoard
        key={`${list.id}:${showCompleted}:${details?.task.id ?? ""}`}
        list={list}
        lists={collection.items}
        initialPage={{
          items: page.items.map(({ id, title, priority, status, version }) => ({
            id,
            title,
            priority,
            status,
            version,
          })),
          next_cursor: page.next_cursor,
        }}
        completed={showCompleted}
        initialDetails={details}
      />
    </Workspace>
  );
}
