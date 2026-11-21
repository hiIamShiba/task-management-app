import "server-only";
import type { Pool } from "pg";
import { loopbackHosts, readAuthConfig } from "../src/server/auth/config.ts";
import { readServerEnvironment } from "../src/server/env.ts";
import { localMailCapture } from "../src/server/mail/capture.ts";
import { dispatchAccountMail } from "../src/server/mail/dispatch.ts";
import { readMailKey } from "../src/server/mail/outbox.ts";

export function localAccountMailBatch() {
  const { origin, secure } = readAuthConfig();
  const databaseUrl = new URL(readServerEnvironment().DATABASE_URL);
  if (secure || !loopbackHosts.includes(databaseUrl.hostname))
    throw new Error(
      "Account mail capture requires a loopback HTTP origin and database",
    );
  const key = readMailKey();
  const capture = localMailCapture(
    process.env.MAIL_CAPTURE_DIR || ".local-mail",
  );
  return async (pool: Pool, stopping: AbortSignal) => {
    await capture.purgeExpired();
    return dispatchAccountMail(pool, key, origin, capture, stopping);
  };
}
