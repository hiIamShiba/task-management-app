import "server-only";
import { closePool, getPool } from "../src/server/db/pool.ts";
import { generateWeeklyOccurrences } from "../src/server/recurrence/generation.ts";
import { localAccountMailBatch } from "./local-account-mail.ts";
import { runWorker } from "./loop.ts";

const stopping = new AbortController();
const stop = () => stopping.abort();
process.once("SIGINT", stop);
process.once("SIGTERM", stop);

try {
  const args = process.argv.slice(2);
  const once = args.length === 1 && args[0] === "--once";
  if (args.length && !once) throw new Error("Expected --once or no arguments");
  const accountMail = localAccountMailBatch();
  await runWorker(await getPool(), stopping.signal, {
    accountMail,
    automation: { generate: generateWeeklyOccurrences },
    once,
  });
} catch {
  console.error(JSON.stringify({ code: "WORKER_EXIT_FAILURE" }));
  process.exitCode = 1;
} finally {
  process.off("SIGINT", stop);
  process.off("SIGTERM", stop);
  await closePool();
}
