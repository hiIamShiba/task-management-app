import "server-only";
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { idSchema, taskTitlePatchSchema } from "../../contracts/resources.ts";
import { requireVersion } from "../api/preconditions.ts";
import { lockOwnedResources, withOwnerTransaction } from "../db/transaction.ts";
import { findOwnedTask, renameOwnedTask } from "../repositories/tasks.ts";

// Internal service seam, not an authenticated public API. M04 resolves owners from sessions.
export function createTaskService(pool: Pool) {
  return {
    async read(ownerId: string, taskId: string) {
      return findOwnedTask(
        pool,
        idSchema.parse(ownerId),
        idSchema.parse(taskId),
      );
    },
    async rename(
      ownerId: string,
      taskId: string,
      input: unknown,
      ifMatch: string | null,
      requestId: string,
    ) {
      idSchema.parse(ownerId);
      idSchema.parse(taskId);
      idSchema.parse(requestId);
      return withOwnerTransaction(pool, ownerId, async (client) => {
        const found = await findOwnedTask(client, ownerId, taskId);
        await lockOwnedResources(client, ownerId, {
          lists: [found.list_id],
          tasks: [taskId],
        });
        const current = await findOwnedTask(client, ownerId, taskId);
        requireVersion(ifMatch, current.version);
        const patch = taskTitlePatchSchema.parse(input);
        const task = await renameOwnedTask(
          client,
          ownerId,
          taskId,
          patch.title,
        );
        // Mutation + redacted audit insertion either both commit or both roll back.
        await client.query(
          `INSERT INTO app.audit_events
          (id, request_id, actor_user_id, event_code, resource_type, resource_id, outcome)
          VALUES ($1, $2, $3, 'TASK_TITLE_CHANGED', 'task', $4, 'success')`,
          [randomUUID(), requestId, ownerId, taskId],
        );
        return task;
      });
    },
  };
}
