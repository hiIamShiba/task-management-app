import "server-only";
import type { Pool, PoolClient } from "pg";
import {
  dateSchema,
  idSchema,
  instantSchema,
  taskTitlePatchSchema,
  type DashboardQuery,
  type SubtaskCreate,
  type TaskCollectionPage,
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
  withAutomationOwnerTransaction,
  withReadSnapshot,
} from "../db/transaction.ts";
import { readOwnerTimezone } from "../db/timezone.ts";
import { findOwnedList } from "../repositories/lists.ts";
import { readServerEnvironment } from "../env.ts";
import { calendar } from "../calendar.ts";
import { systemClock } from "../ports.ts";
import {
  countOwnedDashboardTasks,
  editOwnedTask,
  findOwnedTask,
  findOwnedTaskDetails,
  findOwnedTaskCollection,
  findOwnedSubtaskPage,
  findOwnedSubtree,
  insertOwnedTask,
  readOccurrenceSchedule,
  type TaskCollectionPosition,
  type TaskQueryScope,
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

function cursorPosition(tuple: readonly unknown[]) {
  const createdAt = instantSchema.safeParse(tuple[0]);
  const id = idSchema.safeParse(tuple[1]);
  if (!createdAt.success || !id.success) throw new ApiError("VALIDATION_ERROR");
  return { createdAt: createdAt.data, id: id.data };
}

function collectionPosition(
  tuple: (string | number | null)[],
  sort: TaskQueryScope["sort"],
): TaskCollectionPosition {
  const position = cursorPosition(tuple);
  const key = tuple[2];
  const valid =
    sort === "created_at"
      ? tuple.length === 2
      : tuple.length === 3 &&
        (sort === "due_date"
          ? key === null || dateSchema.safeParse(key).success
          : typeof key === "number" &&
            Number.isInteger(key) &&
            key >= 1 &&
            key <= 4);
  if (!valid) throw new ApiError("VALIDATION_ERROR");
  return { ...position, key: key ?? null };
}

export function createTaskService(
  pool: Pool,
  authorize?: (client: PoolClient) => Promise<void>,
  cancel: CancelResourceWork = cancelResourceWork,
  adapter = calendar,
  clock = systemClock,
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

  async function readSubtasks(
    db: PoolClient,
    ownerId: string,
    parentId: string,
    query: TaskDetailsQuery,
  ): Promise<TaskPage> {
    const codec = createCursorCodec(readServerEnvironment().CURSOR_SECRET);
    const scope = { parentId };
    let after = null;
    if (query.subtask_cursor) {
      const tuple = codec.decode(query.subtask_cursor, ownerId, scope);
      if (tuple.length !== 2) throw new ApiError("VALIDATION_ERROR");
      after = cursorPosition(tuple);
    }
    const { items, hasMore } = await findOwnedSubtaskPage(
      db,
      ownerId,
      parentId,
      query.limit,
      after,
      adapter,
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
    dashboard: (ownerId: string, filters: DashboardQuery) => {
      const asOf = clock.now();
      return withReadSnapshot(pool, async (client) => {
        if (filters.list_id)
          await findOwnedList(client, ownerId, filters.list_id);
        const timezone = await readOwnerTimezone(client, ownerId);
        return countOwnedDashboardTasks(
          client,
          ownerId,
          filters,
          asOf,
          timezone,
          adapter,
        );
      });
    },
    collection: (
      ownerId: string,
      query: TaskCollectionQuery,
    ): Promise<TaskCollectionPage> =>
      withReadSnapshot(pool, async (client) => {
        const view = query.view ?? null;
        const listId =
          query.list_id || view === "inbox"
            ? (await findOwnedList(client, ownerId, query.list_id)).id
            : null;
        const plannedDay = view === "today" || view === "upcoming";
        const overdue = view === "overdue";
        const asOf = clock.now();
        const timezone =
          plannedDay || overdue
            ? await readOwnerTimezone(client, ownerId)
            : null;
        const today =
          plannedDay && timezone
            ? adapter.localDate(asOf.toISOString(), timezone)
            : null;
        const sort = query.sort ?? "created_at";
        const scope: TaskQueryScope = {
          view,
          listId,
          today,
          status:
            query.status ?? (view === "completed" ? "completed" : "active"),
          priority: query.priority ?? null,
          search: query.search ?? null,
          dateFrom: query.date_from ?? null,
          dateTo: query.date_to ?? null,
          sort,
          order: query.order ?? (sort === "due_date" ? "asc" : "desc"),
        };
        const codec = createCursorCodec(readServerEnvironment().CURSOR_SECRET);
        const after = query.cursor
          ? collectionPosition(codec.decode(query.cursor, ownerId, scope), sort)
          : null;
        const includeParentTitles = query.include_parent_titles === "true";
        const { items, hasMore, count } = await findOwnedTaskCollection(
          client,
          ownerId,
          scope,
          query.limit,
          after,
          adapter,
          {
            overdue: overdue && timezone ? { asOf, timezone } : undefined,
            includeParentTitles,
          },
        );
        const last = items.at(-1)?.position;
        return {
          items: items.map(({ task }) => task),
          next_cursor:
            hasMore && last
              ? codec.encode(
                  ownerId,
                  scope,
                  sort === "created_at"
                    ? [last.createdAt, last.id]
                    : [last.createdAt, last.id, last.key],
                )
              : null,
          ...(after ? {} : { total_count: count }),
          ...(includeParentTitles
            ? {
                parent_titles: Object.fromEntries(
                  items.flatMap(({ task, parentTitle }) =>
                    task.parent_task_id && parentTitle
                      ? [[task.parent_task_id, parentTitle]]
                      : [],
                  ),
                ),
              }
            : {}),
        };
      }),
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
      withReadSnapshot(pool, async (client) => {
        const details = await findOwnedTaskDetails(
          client,
          ownerId,
          taskId,
          adapter,
        );
        const subtasks = await readSubtasks(
          client,
          ownerId,
          details.task.id,
          query,
        );
        return { ...details, subtasks };
      }),
    create: (ownerId: string, input: TaskCreate) =>
      withAutomationOwnerTransaction(pool, ownerId, async (client) => {
        await authorize?.(client);
        const listId =
          input.list_id ?? (await findOwnedList(client, ownerId)).id;
        await lockOwnedResources(client, ownerId, { lists: [listId] });
        return insertOwnedTask(client, ownerId, listId, input, adapter);
      }),
    createSubtask: (ownerId: string, parentId: string, input: SubtaskCreate) =>
      withAutomationOwnerTransaction(pool, ownerId, async (client) => {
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
      withAutomationOwnerTransaction(pool, ownerId, async (client) => {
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
        const changesPlacementOrDeadline =
          listId !== current.list_id ||
          parentId !== current.parent_task_id ||
          changes.due_date !== undefined ||
          changes.due_time !== undefined ||
          changes.due_timezone !== undefined;
        const occurrence = changesPlacementOrDeadline
          ? await readOccurrenceSchedule(client, ownerId, current.id)
          : undefined;
        if (occurrence?.series_id && listId !== current.list_id)
          throw invalidHierarchy("list_id");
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
          if (occurrence) throw invalidHierarchy("parent_task_id");
        }
        const task = await editOwnedTask(
          client,
          ownerId,
          current,
          changes,
          adapter,
          occurrence?.scheduled_timezone,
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
      return withAutomationOwnerTransaction(pool, ownerId, async (client) => {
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
      withAutomationOwnerTransaction(pool, ownerId, async (client) => {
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
