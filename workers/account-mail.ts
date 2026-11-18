import "server-only";
import { setTimeout } from "node:timers/promises";
import { loopbackHosts, readAuthConfig } from "../src/server/auth/config.ts";
import { closePool, getPool } from "../src/server/db/pool.ts";
import { readServerEnvironment } from "../src/server/env.ts";
import { localMailCapture } from "../src/server/mail/capture.ts";
import { dispatchAccountMail } from "../src/server/mail/dispatch.ts";
import { readMailKey } from "../src/server/mail/outbox.ts";

const stopping = new AbortController();
const stop = () => stopping.abort();
process.once("SIGINT", stop);
process.once("SIGTERM", stop);

try {
  const config = readAuthConfig();
  const args = process.argv.slice(2);
  const watch = args.length === 1 && args[0] === "--watch";
  const databaseUrl = new URL(readServerEnvironment().DATABASE_URL);
  if (
    config.secure ||
    !loopbackHosts.includes(databaseUrl.hostname) ||
    (args.length && !watch)
  )
    throw new Error(
      "Account mail capture requires a loopback HTTP origin and database",
    );
  const key = readMailKey();
  const capture = localMailCapture(
    process.env.MAIL_CAPTURE_DIR || ".local-mail",
  );
  const db = await getPool();
  do {
    await capture.purgeExpired();
    const processed = await dispatchAccountMail(
      db,
      key,
      config.origin,
      capture,
      stopping.signal,
    );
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
