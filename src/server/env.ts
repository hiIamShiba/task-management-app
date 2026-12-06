import "server-only";
import { z } from "zod";
import { loopbackHosts } from "./auth/config.ts";

const connectionString = z.string().refine((value) => {
  try {
    const url = new URL(value);
    return (
      ["postgres:", "postgresql:"].includes(url.protocol) &&
      decodeURIComponent(url.username) === "task_app_runtime" &&
      Boolean(url.password && url.hostname && url.pathname.slice(1)) &&
      !url.hash &&
      [...url.searchParams.keys()].every((key) => key === "sslmode")
    );
  } catch {
    return false;
  }
});
const environmentSchema = z.object({
  DATABASE_URL: connectionString,
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(20).default(5),
  CURSOR_SECRET: z.string().min(32),
});
export type ServerEnvironment = z.infer<typeof environmentSchema>;

export function readServerEnvironment(
  source: Record<string, string | undefined> = process.env,
): ServerEnvironment {
  const result = environmentSchema.safeParse(source);
  // Zod issue details may contain configuration values. Throw a static error.
  if (!result.success)
    throw new Error("Invalid server environment; see .env.example");
  const url = new URL(result.data.DATABASE_URL);
  const sslModes = url.searchParams.getAll("sslmode");
  if (sslModes.length > 1)
    throw new Error("Runtime database SSL mode must be unambiguous");
  const localOrigin = URL.parse(source.APP_ORIGIN ?? "");
  const local =
    source.TASK_APP_LOCAL === "1" &&
    localOrigin?.protocol === "http:" &&
    loopbackHosts.includes(localOrigin.hostname) &&
    loopbackHosts.includes(url.hostname);
  if (result.data.NODE_ENV === "production" && !local) {
    if (
      result.data.CURSOR_SECRET === "local-only-cursor-key-change-before-deploy"
    )
      throw new Error("Replace local cursor secret before deployment");
    if (
      !["verify-full", "verify-ca"].includes(sslModes[0]) ||
      source.NODE_TLS_REJECT_UNAUTHORIZED === "0"
    )
      throw new Error("Production database requires verified TLS");
  }
  return result.data;
}
