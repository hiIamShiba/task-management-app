import "server-only";
import type { Pool, PoolClient } from "pg";
import {
  idSchema,
  instantSchema,
  taskTitlePatchSchema,
  type TaskCollectionQuery,
  type TaskCreate,
  type TaskPage,
  type TaskPatch,
} from "../../contracts/resources.ts";
import { ApiError } from "../api/errors.ts";
import { createCursorCodec } from "../api/pagination.ts";
import { requireVersion } from "../api/preconditions.ts";
import { lockOwnedResources, withOwnerTransaction } from "../db/transaction.ts";
import { findOwnedList } from "../repositories/lists.ts";
import { readServerEnvironment } from "../env.ts";
import { calendar } from "../calendar.ts";
import {
  editOwnedTask,
  findOwnedTask,
  findOwnedTaskDetails,
  findOwnedTaskPage,
  insertOwnedTask,
} from "../repositories/tasks.ts";
import {
  auditResource,
  cancelResourceWork,
  deleteResource,
  type CancelResourceWork,
} from "./resource-deletion.ts";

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
    targetList?: string,
  ) {
    await authorize?.(client);
    const current = await findOwnedTask(client, ownerId, taskId, adapter);
    await lockOwnedResources(client, ownerId, {
      lists: targetList ? [current.list_id, targetList] : [current.list_id],
      tasks: [taskId],
    });
    return findOwnedTask(client, ownerId, taskId, adapter);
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
      const status = query.status ?? "active";
      const filters = { listId, status };
      const codec = createCursorCodec(readServerEnvironment().CURSOR_SECRET);
      let after = null;
      if (query.cursor) {
        const tuple = codec.decode(query.cursor, ownerId, filters);
        const createdAt = instantSchema.safeParse(tuple[0]);
        const id = idSchema.safeParse(tuple[1]);
        if (tuple.length !== 2 || !createdAt.success || !id.success)
          throw new ApiError("VALIDATION_ERROR");
        after = { createdAt: createdAt.data, id: id.data };
      }
      const { items, hasMore } = await findOwnedTaskPage(
        pool,
        ownerId,
        listId,
        status,
        query.limit,
        after,
        adapter,
      );
      const last = items.at(-1);
      return {
        items: items.map(({ task }) => task),
        next_cursor:
          hasMore && last
            ? codec.encode(ownerId, filters, [last.cursorTime, last.task.id])
            : null,
      };
    },
    read: (ownerId: string, taskId: string) =>
      findOwnedTask(
        pool,
        idSchema.parse(ownerId),
        idSchema.parse(taskId),
        adapter,
      ),
    details: (ownerId: string, taskId: string) =>
      findOwnedTaskDetails(pool, ownerId, taskId, adapter),
    create: (ownerId: string, input: TaskCreate) =>
      withOwnerTransaction(pool, ownerId, async (client) => {
        await authorize?.(client);
        const listId =
          input.list_id ?? (await findOwnedList(client, ownerId)).id;
        await lockOwnedResources(client, ownerId, { lists: [listId] });
        return insertOwnedTask(client, ownerId, listId, input, adapter);
      }),
    edit: (
      ownerId: string,
      taskId: string,
      patch: TaskPatch,
      ifMatch: string | null,
      requestId: string,
    ) =>
      withOwnerTransaction(pool, ownerId, async (client) => {
        const current = await lockTask(client, ownerId, taskId, patch.list_id);
        requireVersion(ifMatch, current.version);
        const task = await editOwnedTask(
          client,
          ownerId,
          current,
          {
            ...patch,
            list_id: patch.list_id?.toLowerCase(),
          },
          adapter,
        );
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
        const current = await lockTask(client, ownerId, taskId);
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
        const task = await lockTask(client, ownerId, taskId);
        requireVersion(ifMatch, task.version);
        await deleteResource(
          client,
          ownerId,
          { kind: "task", id: taskId },
          requestId,
          cancel,
        );
      }),
  };
}
