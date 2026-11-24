import "server-only";
import type { Pool } from "pg";
import { loopbackHosts, readAuthConfig } from "../src/server/auth/config.ts";
import { readServerEnvironment } from "../src/server/env.ts";
import { localMailCapture } from "../src/server/mail/capture.ts";
import { dispatchAccountMail } from "../src/server/mail/dispatch.ts";
import { readMailKey } from "../src/server/mail/outbox.ts";
import {
  createHttpsMailProvider,
  readMailProviderConfig,
} from "../src/server/mail/provider.ts";

export function accountMailBatch() {
  const { origin, secure } = readAuthConfig();
  const key = readMailKey();
  const providerConfig = readMailProviderConfig();
  if (providerConfig) {
    const provider = createHttpsMailProvider(providerConfig);
    return (pool: Pool, stopping: AbortSignal) =>
      dispatchAccountMail(pool, key, origin, provider, stopping);
  }
  const databaseUrl = new URL(readServerEnvironment().DATABASE_URL);
  if (secure || !loopbackHosts.includes(databaseUrl.hostname))
    throw new Error(
      "Deployed account mail requires MAIL_PROVIDER=resend with MAIL_API_KEY and MAIL_FROM",
    );
  const capture = localMailCapture(
    process.env.MAIL_CAPTURE_DIR || ".local-mail",
  );
  return async (pool: Pool, stopping: AbortSignal) => {
    await capture.purgeExpired();
    return dispatchAccountMail(pool, key, origin, capture, stopping);
  };
}

export const localAccountMailBatch = accountMailBatch;
