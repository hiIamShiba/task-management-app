import "server-only";
import { ApiError } from "../api/errors.ts";
import { getPool } from "../db/pool.ts";
import { createListService } from "./lists.ts";
import { createTaskService } from "./tasks.ts";

export async function loadWorkspaceLists(owner: string) {
  return (await createListService(await getPool()).collection(owner)).items;
}

export async function loadTaskWorkspace(
  owner: string,
  kind: "inbox" | "lists" | "tasks",
  id: string | undefined,
  completed: boolean,
) {
  const pool = await getPool();
  const tasks = createTaskService(pool);
  const [lists, details] = await Promise.all([
    loadWorkspaceLists(owner),
    kind === "tasks" && id ? tasks.details(owner, id) : undefined,
  ]);
  const listId = kind === "lists" ? id?.toLowerCase() : details?.task.list_id;
  const list = lists.find((item) =>
    listId ? item.id === listId : item.is_system,
  );
  if (!list) throw new ApiError("NOT_FOUND");
  const showCompleted = completed || details?.task.status === "completed";
  const page = await tasks.collection(owner, {
    list_id: list.id,
    status: showCompleted ? "completed" : "active",
    limit: 50,
  });
  return { lists, list, details, showCompleted, page };
}
