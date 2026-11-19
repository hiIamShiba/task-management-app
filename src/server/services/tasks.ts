import "server-only";
import type { Pool, PoolClient } from "pg";
import {
  idSchema,
  instantSchema,
  taskTitlePatchSchema,
  type SubtaskCreate,
  type TaskCollectionQuery,
  type TaskCreate,
  type TaskDetailsQuery,
  type TaskPage,
  type TaskPatch,
} from "../../contracts/resources.ts";
import { ApiError } from "../api/errors.ts";
import { createCursorCodec } from "../api/pagination.ts";
import { requireVersion } from "../api/preconditions.ts";
import {
  lockOwnedResources,
  withOwnerTransaction,
  withTransaction,
} from "../db/transaction.ts";
import { findOwnedList } from "../repositories/lists.ts";
import { readServerEnvironment } from "../env.ts";
import { calendar } from "../calendar.ts";
import {
  editOwnedTask,
  findOwnedTask,
  findOwnedTaskDetails,
  findOwnedTaskPage,
  findOwnedSubtree,
  insertOwnedTask,
  isOwnedOccurrence,
} from "../repositories/tasks.ts";
import {
  auditResource,
  cancelResourceWork,
  deleteResource,
  type CancelResourceWork,
} from "./resource-deletion.ts";

function invalidHierarchy(field: "list_id" | "parent_task_id") {
  return new ApiError("VALIDATION_ERROR", {
    [field]: { message_key: "error.invalidField", params: {} },
  });
}

export function createTaskService(
  pool: Pool,
  authorize?: (client: PoolClient) => Promise<void>,
  cancel: CancelResourceWork = cancelResourceWork,
  adapter = calendar,
) {
  async function lockTask(
    client: PoolClient,
    ownerId: string,
    taskId: string,
    patch: TaskPatch = {},
    deleting = false,
  ) {
    await authorize?.(client);
    const current = await findOwnedTask(client, ownerId, taskId, adapter);
    const listId = patch.list_id ?? current.list_id;
    const parentId =
      patch.parent_task_id === undefined
        ? current.parent_task_id
        : patch.parent_task_id;
    const subtree =
      deleting ||
      listId !== current.list_id ||
      patch.status === "completed" ||
      parentId !== current.parent_task_id
        ? await findOwnedSubtree(client, ownerId, current.id)
        : [];
    await lockOwnedResources(client, ownerId, {
      lists: [current.list_id, listId],
      tasks: [
        current.id,
        ...subtree.map(({ id }) => id),
        ...(current.parent_task_id ? [current.parent_task_id] : []),
        ...(parentId ? [parentId] : []),
      ],
    });
    return {
      current: await findOwnedTask(client, ownerId, taskId, adapter),
      listId,
      parentId,
      subtree,
    };
  }

  async function readPage(
    db: Pool | PoolClient,
    ownerId: string,
    query: { limit: number; cursor?: string },
    scope:
      | {
          listId: string | null;
          status: NonNullable<TaskCollectionQuery["status"]>;
        }
      | { parentId: string },
  ): Promise<TaskPage> {
    const codec = createCursorCodec(readServerEnvironment().CURSOR_SECRET);
    let after = null;
    if (query.cursor) {
      const tuple = codec.decode(query.cursor, ownerId, scope);
      const createdAt = instantSchema.safeParse(tuple[0]);
      const id = idSchema.safeParse(tuple[1]);
      if (tuple.length !== 2 || !createdAt.success || !id.success)
        throw new ApiError("VALIDATION_ERROR");
      after = { createdAt: createdAt.data, id: id.data };
    }
    const { items, hasMore } = await findOwnedTaskPage(
      db,
      ownerId,
      "listId" in scope ? scope.listId : null,
      "status" in scope ? scope.status : "all",
      query.limit,
      after,
      adapter,
      "parentId" in scope ? scope.parentId : null,
    );
    const last = items.at(-1);
    return {
      items: items.map(({ task }) => task),
      next_cursor:
        hasMore && last
          ? codec.encode(ownerId, scope, [last.cursorTime, last.task.id])
          : null,
    };
  }

  return {
    async collection(
      ownerId: string,
      query: TaskCollectionQuery,
    ): Promise<TaskPage> {
      const listId =
        query.list_id || query.view
          ? (await findOwnedList(pool, ownerId, query.list_id)).id
          : null;
      return readPage(pool, ownerId, query, {
        listId,
        status: query.status ?? "active",
      });
    },
    read: (ownerId: string, taskId: string) =>
      findOwnedTask(
        pool,
        idSchema.parse(ownerId),
        idSchema.parse(taskId),
        adapter,
      ),
    details: (
      ownerId: string,
      taskId: string,
      query: TaskDetailsQuery = { limit: 50 },
    ) =>
      withTransaction(pool, async (client) => {
        await client.query(
          "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY",
        );
        const details = await findOwnedTaskDetails(
          client,
          ownerId,
          taskId,
          adapter,
        );
        const subtasks = await readPage(
          client,
          ownerId,
          { limit: query.limit, cursor: query.subtask_cursor },
          { parentId: details.task.id },
        );
        return { ...details, subtasks };
      }),
    create: (ownerId: string, input: TaskCreate) =>
      withOwnerTransaction(pool, ownerId, async (client) => {
        await authorize?.(client);
        const listId =
          input.list_id ?? (await findOwnedList(client, ownerId)).id;
        await lockOwnedResources(client, ownerId, { lists: [listId] });
        return insertOwnedTask(client, ownerId, listId, input, adapter);
      }),
    createSubtask: (ownerId: string, parentId: string, input: SubtaskCreate) =>
      withOwnerTransaction(pool, ownerId, async (client) => {
        const { current } = await lockTask(client, ownerId, parentId);
        return insertOwnedTask(
          client,
          ownerId,
          current.list_id,
          input,
          adapter,
          current.id,
        );
      }),
    edit: (
      ownerId: string,
      taskId: string,
      patch: TaskPatch,
      ifMatch: string | null,
      requestId: string,
    ) =>
      withOwnerTransaction(pool, ownerId, async (client) => {
        const changes = {
          ...patch,
          list_id: patch.list_id?.toLowerCase(),
          parent_task_id:
            patch.parent_task_id?.toLowerCase() ?? patch.parent_task_id,
        };
        const { current, listId, parentId, subtree } = await lockTask(
          client,
          ownerId,
          taskId,
          changes,
        );
        requireVersion(ifMatch, current.version);
        if (
          parentId &&
          (parentId !== current.parent_task_id || listId !== current.list_id)
        ) {
          if (subtree.some(({ id }) => id === parentId))
            throw invalidHierarchy("parent_task_id");
          const parent = await findOwnedTask(
            client,
            ownerId,
            parentId,
            adapter,
          );
          if (parent.list_id !== listId)
            throw invalidHierarchy(
              changes.parent_task_id ? "parent_task_id" : "list_id",
            );
          if (await isOwnedOccurrence(client, ownerId, current.id))
            throw invalidHierarchy("parent_task_id");
        }
        const task = await editOwnedTask(
          client,
          ownerId,
          current,
          changes,
          adapter,
        );
        if (changes.status === "completed") {
          for (const item of subtree) {
            if (item.status !== "completed")
              await cancel(
                client,
                ownerId,
                { kind: "task", id: item.id },
                "complete",
              );
          }
        }
        if (patch.title !== undefined)
          await auditResource(
            client,
            ownerId,
            { kind: "task", id: taskId },
            "TASK_TITLE_CHANGED",
            requestId,
          );
        return task;
      }),
    // Preserve the narrow foundation caller and its validation order.
    rename: (
      ownerId: string,
      taskId: string,
      input: unknown,
      ifMatch: string | null,
      requestId: string,
    ) => {
      idSchema.parse(requestId);
      return withOwnerTransaction(pool, ownerId, async (client) => {
        const { current } = await lockTask(client, ownerId, taskId);
        requireVersion(ifMatch, current.version);
        const patch = taskTitlePatchSchema.parse(input);
        const task = await editOwnedTask(
          client,
          ownerId,
          current,
          patch,
          adapter,
        );
        await auditResource(
          client,
          ownerId,
          { kind: "task", id: taskId },
          "TASK_TITLE_CHANGED",
          requestId,
        );
        return task;
      });
    },
    delete: (
      ownerId: string,
      taskId: string,
      ifMatch: string | null,
      requestId: string,
    ) =>
      withOwnerTransaction(pool, ownerId, async (client) => {
        const { current, subtree } = await lockTask(
          client,
          ownerId,
          taskId,
          {},
          true,
        );
        requireVersion(ifMatch, current.version);
        for (const item of subtree) {
          if (item.id !== current.id)
            await cancel(
              client,
              ownerId,
              { kind: "task", id: item.id },
              "delete",
            );
        }
        await deleteResource(
          client,
          ownerId,
          { kind: "task", id: current.id },
          requestId,
          cancel,
        );
      }),
  };
}
