import "server-only";
import type { NextRequest } from "next/server";
import type { Pool, PoolClient } from "pg";
import {
  dashboardQuerySchema,
  idSchema,
  listWriteSchema,
  subtaskCreateSchema,
  taskCollectionQuerySchema,
  taskCreateSchema,
  taskDetailsQuerySchema,
  taskPatchSchema,
} from "../../contracts/resources.ts";
import {
  recurrenceCreateSchema,
  recurrencePatchSchema,
} from "../../contracts/recurrence.ts";
import { pushSubscriptionSchema } from "../../contracts/push.ts";
import {
  notificationDetailsQuerySchema,
  notificationPreferencesPatchSchema,
  notificationReadSchema,
  notificationsQuerySchema,
} from "../../contracts/notifications.ts";
import { loadSession, requireSessionCsrf } from "../auth/accounts.ts";
import { readAuthConfig } from "../auth/config.ts";
import { authenticateRequest, requireOrigin } from "../auth/request-session.ts";
import { getPool } from "../db/pool.ts";
import { createListService } from "../services/lists.ts";
import { createTaskService } from "../services/tasks.ts";
import { createRecurrenceService } from "../services/recurrence.ts";
import { createPushSubscriptionService } from "../services/push-subscriptions.ts";
import { createNotificationService } from "../services/notifications.ts";
import { systemClock } from "../ports.ts";
import { parseJson, requireEmptyBody } from "./body.ts";
import { ApiError } from "./errors.ts";
import { handleApi, jsonResponse } from "./http.ts";

type ItemContext = { params: Promise<{ id: string }> };

function readQuery(request: NextRequest) {
  const query: Record<string, string> = Object.create(null);
  for (const [key, value] of request.nextUrl.searchParams) {
    if (Object.hasOwn(query, key)) throw new ApiError("VALIDATION_ERROR");
    query[key] = value;
  }
  return query;
}

export function createResourceHandlers(
  db: () => Promise<Pool>,
  getConfig = readAuthConfig,
  clock = systemClock,
) {
  async function sessionContext(request: NextRequest, write: boolean) {
    const config = getConfig();
    const { pool, token, session } = await authenticateRequest(
      request,
      config,
      db,
      !write,
    );
    const csrf = request.headers.get("x-csrf-token");
    if (write) {
      requireOrigin(request, config);
      requireSessionCsrf(session, csrf);
    }
    const authorize = write
      ? async (client: PoolClient) => {
          const current = await loadSession(client, token, config.secret, true);
          if (!current) throw new ApiError("UNAUTHORIZED");
          requireSessionCsrf(current, csrf);
        }
      : undefined;
    return {
      owner: session.user.id,
      lists: createListService(pool, authorize),
      tasks: createTaskService(pool, authorize, undefined, undefined, clock),
      recurrence: createRecurrenceService(pool, authorize),
      push: createPushSubscriptionService(pool, authorize),
      notifications: createNotificationService(pool, authorize),
    };
  }

  type SessionContext = Awaited<ReturnType<typeof sessionContext>>;
  function collection(
    write: boolean,
    action: (
      request: NextRequest,
      session: SessionContext,
    ) => Promise<Response>,
  ) {
    return (request: NextRequest) =>
      handleApi(request, async () =>
        action(request, await sessionContext(request, write)),
      );
  }
  function item(
    write: boolean,
    action: (
      request: NextRequest,
      session: SessionContext,
      id: string,
      requestId: string,
    ) => Promise<Response>,
  ) {
    return (request: NextRequest, { params }: ItemContext) =>
      handleApi(request, async (_, { requestId }) =>
        action(
          request,
          await sessionContext(request, write),
          idSchema.parse((await params).id).toLowerCase(),
          requestId,
        ),
      );
  }

  return {
    notificationPreferences: collection(
      false,
      async (_, { notifications, owner }) => {
        const preferences = await notifications.preferences(owner);
        return jsonResponse(preferences, 200, preferences.version);
      },
    ),
    editNotificationPreferences: collection(
      true,
      async (request, { notifications, owner }) => {
        const preferences = await notifications.patchPreferences(
          owner,
          await parseJson(request, notificationPreferencesPatchSchema),
          request.headers.get("if-match"),
        );
        return jsonResponse(preferences, 200, preferences.version);
      },
    ),
    notifications: collection(
      false,
      async (request, { notifications, owner }) =>
        jsonResponse(
          await notifications.list(
            owner,
            notificationsQuerySchema.parse(readQuery(request)),
          ),
        ),
    ),
    notification: item(false, async (request, { notifications, owner }, id) =>
      jsonResponse(
        await notifications.get(
          owner,
          id,
          notificationDetailsQuerySchema.parse(readQuery(request)),
        ),
      ),
    ),
    markNotificationRead: item(
      true,
      async (request, { notifications, owner }, id) => {
        await parseJson(request, notificationReadSchema);
        return jsonResponse(await notifications.markRead(owner, id));
      },
    ),
    pushSubscriptions: collection(false, async (_, { push, owner }) =>
      jsonResponse(await push.list(owner)),
    ),
    subscribePush: collection(true, async (request, { push, owner }) =>
      jsonResponse(
        await push.subscribe(
          owner,
          await parseJson(request, pushSubscriptionSchema),
        ),
        201,
      ),
    ),
    revokePush: item(true, async (request, { push, owner }, id) => {
      await requireEmptyBody(request);
      await push.revoke(owner, id);
      return new Response(null, { status: 204 });
    }),
    createSeries: collection(true, async (request, { recurrence, owner }) => {
      const result = await recurrence.create(
        owner,
        await parseJson(request, recurrenceCreateSchema),
      );
      return jsonResponse(result, 201, result.series.version);
    }),
    series: item(false, async (_, { recurrence, owner }, id) => {
      const series = await recurrence.read(owner, id);
      return jsonResponse(series, 200, series.version);
    }),
    editSeries: item(true, async (request, { recurrence, owner }, id) => {
      const series = await recurrence.patch(
        owner,
        id,
        await parseJson(request, recurrencePatchSchema),
        request.headers.get("if-match"),
      );
      return jsonResponse(series, 200, series.version);
    }),
    deleteSeries: item(
      true,
      async (request, { recurrence, owner }, id, requestId) => {
        await requireEmptyBody(request);
        await recurrence.delete(
          owner,
          id,
          request.headers.get("if-match"),
          requestId,
        );
        return new Response(null, { status: 204 });
      },
    ),
    dashboard: collection(false, async (request, { tasks, owner }) =>
      jsonResponse(
        await tasks.dashboard(
          owner,
          dashboardQuerySchema.parse(readQuery(request)),
        ),
      ),
    ),
    lists: collection(false, async (_, { lists, owner }) =>
      jsonResponse(await lists.collection(owner)),
    ),
    createList: collection(true, async (request, { lists, owner }) => {
      const { name } = await parseJson(request, listWriteSchema);
      const list = await lists.create(owner, name);
      return jsonResponse(list, 201, list.version);
    }),
    list: item(false, async (_, { lists, owner }, id) => {
      const list = await lists.read(owner, id);
      return jsonResponse(list, 200, list.version);
    }),
    renameList: item(true, async (request, { lists, owner }, id) => {
      const { name } = await parseJson(request, listWriteSchema);
      const list = await lists.rename(
        owner,
        id,
        name,
        request.headers.get("if-match"),
      );
      return jsonResponse(list, 200, list.version);
    }),
    deleteList: item(true, async (request, { lists, owner }, id, requestId) => {
      await requireEmptyBody(request);
      await lists.delete(owner, id, request.headers.get("if-match"), requestId);
      return new Response(null, { status: 204 });
    }),
    tasks: collection(false, async (request, { tasks, owner }) =>
      jsonResponse(
        await tasks.collection(
          owner,
          taskCollectionQuerySchema.parse(readQuery(request)),
        ),
      ),
    ),
    createTask: collection(true, async (request, { tasks, owner }) => {
      const input = await parseJson(request, taskCreateSchema);
      const task = await tasks.create(owner, input);
      return jsonResponse(task, 201, task.version);
    }),
    task: item(false, async (request, { tasks, owner }, id) => {
      const details = await tasks.details(
        owner,
        id,
        taskDetailsQuerySchema.parse(readQuery(request)),
      );
      return jsonResponse(details, 200, details.task.version);
    }),
    createSubtask: item(true, async (request, { tasks, owner }, id) => {
      const input = await parseJson(request, subtaskCreateSchema);
      const task = await tasks.createSubtask(owner, id, input);
      return jsonResponse(task, 201, task.version);
    }),
    editTask: item(true, async (request, { tasks, owner }, id, requestId) => {
      const patch = await parseJson(request, taskPatchSchema);
      const task = await tasks.edit(
        owner,
        id,
        patch,
        request.headers.get("if-match"),
        requestId,
      );
      return jsonResponse(task, 200, task.version);
    }),
    deleteTask: item(true, async (request, { tasks, owner }, id, requestId) => {
      await requireEmptyBody(request);
      await tasks.delete(owner, id, request.headers.get("if-match"), requestId);
      return new Response(null, { status: 204 });
    }),
  };
}

export const resourceHandlers = createResourceHandlers(getPool);
