import "server-only";
import type { Pool, PoolClient } from "pg";
import { ApiError } from "../api/errors.ts";
import { requireVersion } from "../api/preconditions.ts";
import {
  lockOwnedResources,
  withAutomationOwnerTransaction,
} from "../db/transaction.ts";
import {
  findOwnedList,
  findOwnedLists,
  insertOwnedList,
  renameOwnedList,
} from "../repositories/lists.ts";
import {
  cancelResourceWork,
  deleteResource,
  type CancelResourceWork,
} from "./resource-deletion.ts";

export function createListService(
  pool: Pool,
  authorize?: (client: PoolClient) => Promise<void>,
  cancel: CancelResourceWork = cancelResourceWork,
) {
  async function requireEditableList(
    client: PoolClient,
    ownerId: string,
    listId: string,
    ifMatch: string | null,
  ) {
    await authorize?.(client);
    await lockOwnedResources(client, ownerId, { lists: [listId] });
    const list = await findOwnedList(client, ownerId, listId);
    if (list.is_system) throw new ApiError("SYSTEM_LIST_PROTECTED");
    requireVersion(ifMatch, list.version);
  }

  return {
    collection: (ownerId: string) => findOwnedLists(pool, ownerId),
    read: (ownerId: string, listId?: string) =>
      findOwnedList(pool, ownerId, listId),
    create: (ownerId: string, name: string) =>
      withAutomationOwnerTransaction(pool, ownerId, async (client) => {
        await authorize?.(client);
        return insertOwnedList(client, ownerId, name);
      }),
    rename: (
      ownerId: string,
      listId: string,
      name: string,
      ifMatch: string | null,
    ) =>
      withAutomationOwnerTransaction(pool, ownerId, async (client) => {
        await requireEditableList(client, ownerId, listId, ifMatch);
        return renameOwnedList(client, ownerId, listId, name);
      }),
    delete: (
      ownerId: string,
      listId: string,
      ifMatch: string | null,
      requestId: string,
    ) =>
      withAutomationOwnerTransaction(pool, ownerId, async (client) => {
        await requireEditableList(client, ownerId, listId, ifMatch);
        await deleteResource(
          client,
          ownerId,
          { kind: "list", id: listId },
          requestId,
          cancel,
        );
      }),
  };
}
