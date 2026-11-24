import "server-only";
import { closePool, getPool } from "../src/server/db/pool.ts";
import { generateOccurrences } from "../src/server/recurrence/generation.ts";
import { readPushConfig } from "../src/server/push/config.ts";
import { prepareDeadlinePush } from "../src/server/push/deadline.ts";
import {
  prepareDigestPush,
  writeDigest,
} from "../src/server/notifications/digest.ts";
import { planDueDigests } from "../src/server/notifications/digest-plan.ts";
import { createWebPushTransport } from "../src/server/push/transport.ts";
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
  const push = readPushConfig();
  await runWorker(await getPool(), stopping.signal, {
    accountMail,
    automation: {
      generate: generateOccurrences,
      planDigests: planDueDigests,
      writeDigest,
      ...(push
        ? {
            push: {
              prepare: (client, job) =>
                job.kind === "digest"
                  ? prepareDigestPush(client, job)
                  : prepareDeadlinePush(client, job),
              transport: createWebPushTransport(push),
            },
          }
        : {}),
    },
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
