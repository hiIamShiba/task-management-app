import "server-only";
import { closePool, getPool } from "../src/server/db/pool.ts";
import { readPushConfig } from "../src/server/push/config.ts";
import { rotatePushSubscriptions } from "../src/server/services/push-subscriptions.ts";

try {
  const config = readPushConfig();
  if (!config) throw new Error("Push configuration unavailable");
  const count = await rotatePushSubscriptions(await getPool(), config);
  console.log(JSON.stringify({ code: "PUSH_KEYS_ROTATED", count }));
} catch {
  console.error(JSON.stringify({ code: "PUSH_KEY_ROTATION_FAILED" }));
  process.exitCode = 1;
} finally {
  await closePool();
}
