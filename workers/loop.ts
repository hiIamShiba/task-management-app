import "server-only";
import { randomUUID } from "node:crypto";
import { setTimeout } from "node:timers/promises";
import type { Pool } from "pg";
import {
  dispatchAutomation,
  type AutomationHandlers,
} from "../src/server/automation/worker.ts";

export async function runWorker(
  pool: Pool,
  stopping: AbortSignal,
  options: {
    automation: AutomationHandlers;
    accountMail: (pool: Pool, stopping: AbortSignal) => Promise<number>;
    once?: boolean;
  },
) {
  const workerId = randomUUID();
  let automation = 0;
  let accountMail = 0;
  const log = (code: string) =>
    console.log(JSON.stringify({ code, workerId, automation, accountMail }));
  log("WORKER_STARTED");
  const heartbeat = setInterval(() => log("WORKER_HEARTBEAT"), 30_000);
  heartbeat.unref();
  try {
    while (!stopping.aborted) {
      const mailCount = await options.accountMail(pool, stopping);
      accountMail += mailCount;
      const automationCount = await dispatchAutomation(
        pool,
        workerId,
        options.automation,
        stopping,
      );
      automation += automationCount;
      if (options.once || stopping.aborted) break;
      if (mailCount + automationCount === 0)
        await setTimeout(1_000, undefined, { signal: stopping });
    }
  } catch (error) {
    if (
      !stopping.aborted ||
      !(error instanceof Error) ||
      error.name !== "AbortError"
    ) {
      log("WORKER_FAILED");
      throw error;
    }
  } finally {
    clearInterval(heartbeat);
    log("WORKER_STOPPED");
  }
}
