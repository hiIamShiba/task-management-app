import "server-only";
import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import {
  countedListSchema,
  type CountedList,
} from "../../contracts/resources.ts";
import { ApiError } from "../api/errors.ts";

type ListRow = Omit<CountedList, "created_at" | "updated_at"> & {
  created_at: Date;
  updated_at: Date;
};

const selectList = `
  SELECT l.id, l.name, l.is_system, l.version, l.created_at, l.updated_at,
    (SELECT count(*)::int FROM app.tasks t WHERE t.user_id = l.user_id AND t.list_id = l.id) AS task_count
  FROM app.task_lists l WHERE l.user_id = $1`;

function toList(row: ListRow) {
  return countedListSchema.parse({
    ...row,
    created_at: row.created_at.toISOString(),
    updated_at: row.updated_at.toISOString(),
  });
}

export async function findOwnedLists(db: Pool | PoolClient, ownerId: string) {
  const { rows } = await db.query<ListRow>(
    `${selectList} ORDER BY l.is_system DESC, l.created_at, l.id`,
    [ownerId],
  );
  return { items: rows.map(toList) };
}

export async function findOwnedList(
  db: Pool | PoolClient,
  ownerId: string,
  listId?: string,
) {
  const {
    rows: [row],
  } = listId
    ? await db.query<ListRow>(`${selectList} AND l.id = $2`, [ownerId, listId])
    : await db.query<ListRow>(`${selectList} AND l.is_system`, [ownerId]);
  if (!row) throw new ApiError("NOT_FOUND");
  return toList(row);
}

export async function insertOwnedList(
  db: PoolClient,
  ownerId: string,
  name: string,
) {
  const id = randomUUID();
  await db.query(
    "INSERT INTO app.task_lists (id, user_id, name) VALUES ($1, $2, $3)",
    [id, ownerId, name],
  );
  return findOwnedList(db, ownerId, id);
}

export async function renameOwnedList(
  db: PoolClient,
  ownerId: string,
  listId: string,
  name: string,
) {
  await db.query(
    "UPDATE app.task_lists SET name = $3 WHERE user_id = $1 AND id = $2",
    [ownerId, listId, name],
  );
  return findOwnedList(db, ownerId, listId);
}
