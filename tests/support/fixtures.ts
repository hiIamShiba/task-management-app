import { randomUUID } from "node:crypto";
import type pg from "pg";
import { withOwnerTransaction } from "../../src/server/db/transaction.ts";

export async function seedOwners(pool: pg.Pool) {
  const owners = [];
  for (let i = 0; i < 2; i++) {
    const owner = randomUUID();
    const fixture = await withOwnerTransaction(pool, owner, async (client) => {
      await client.query(
        "INSERT INTO app.users (id,email,password_hash,display_name) VALUES ($1,$2,$3,$4)",
        [
          owner,
          `${owner}@example.test`,
          "fixture-only-not-a-real-hash",
          "Test Owner",
        ],
      );
      const {
        rows: [inbox],
      } = await client.query<{ id: string }>(
        "SELECT id FROM app.task_lists WHERE user_id=$1 AND is_system",
        [owner],
      );
      const list = randomUUID();
      await client.query(
        "INSERT INTO app.task_lists (id,user_id,name) VALUES ($1,$2,'Work')",
        [list, owner],
      );
      const ids = [randomUUID(), randomUUID(), randomUUID()];
      for (const [index, id] of ids.entries()) {
        await client.query(
          "INSERT INTO app.tasks (id,user_id,list_id,parent_task_id,title) VALUES ($1,$2,$3,$4,'Fixture task')",
          [id, owner, list, ids[index - 1] ?? null],
        );
      }
      return {
        owner,
        inbox: inbox.id,
        list,
        parent: ids[0],
        child: ids[1],
        grandchild: ids[2],
      };
    });
    owners.push(fixture);
  }
  return owners;
}
