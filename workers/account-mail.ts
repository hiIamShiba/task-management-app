import "server-only";
import { setTimeout } from "node:timers/promises";
import { closePool, getPool } from "../src/server/db/pool.ts";
import { localAccountMailBatch } from "./local-account-mail.ts";

const stopping = new AbortController();
const stop = () => stopping.abort();
process.once("SIGINT", stop);
process.once("SIGTERM", stop);

try {
  const args = process.argv.slice(2);
  const watch = args.length === 1 && args[0] === "--watch";
  if (args.length && !watch)
    throw new Error("Expected --watch or no arguments");
  const processMail = localAccountMailBatch();
  const db = await getPool();
  do {
    const processed = await processMail(db, stopping.signal);
    if (!watch || stopping.signal.aborted) break;
    if (processed === 0)
      await setTimeout(2000, undefined, { signal: stopping.signal });
  } while (!stopping.signal.aborted);
} catch (error) {
  if (!(
    error instanceof Error &&
    error.name === "AbortError" &&
    stopping.signal.aborted
  )) {
    console.error(JSON.stringify({ code: "ACCOUNT_MAIL_DISPATCH_FAILED" }));
    process.exitCode = 1;
  }
} finally {
  process.removeListener("SIGINT", stop);
  process.removeListener("SIGTERM", stop);
  await closePool();
}
