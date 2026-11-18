import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, readdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Mail } from "../ports.ts";

export function localMailCapture(
  directory: string,
): Mail & { purgeExpired(): Promise<void> } {
  return {
    async send(message, signal) {
      const { expiresAt, idempotencyKey } = message;
      const base = join(directory, `${expiresAt.getTime()}-${idempotencyKey}`);
      const temporary = `${base}.${randomUUID()}.tmp`;
      try {
        await writeFile(temporary, JSON.stringify(message, null, 2), {
          flag: "wx",
          mode: 0o600,
          signal,
        });
        signal.throwIfAborted();
        await rename(temporary, `${base}.json`);
        return { state: "accepted" };
      } catch {
        return { state: "retryable" };
      } finally {
        await rm(temporary, { force: true }).catch(() => {});
      }
    },
    async purgeExpired() {
      await mkdir(directory, { recursive: true, mode: 0o700 });
      const entries = await readdir(directory, { withFileTypes: true });
      for (const entry of entries) {
        const match =
          /^(\d{13})-[0-9a-f-]{36}(?:\.json|\.[0-9a-f-]{36}\.tmp)$/.exec(
            entry.name,
          );
        if (entry.isFile() && match && Number(match[1]) <= Date.now())
          await rm(join(directory, entry.name), { force: true });
      }
    },
  };
}
