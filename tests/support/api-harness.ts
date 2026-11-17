import type { z } from "zod";
import { parseJson } from "../../src/server/api/body.ts";
import {
  handleApi,
  jsonResponse,
  type ErrorLogger,
} from "../../src/server/api/http.ts";

export function jsonRequest(body: unknown, headers: HeadersInit = {}) {
  return new Request("http://localhost/api/internal-test", {
    method: "PATCH",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

// Invokes the production adapter and services without exposing a public test route.
export function invokeJson<T>(
  request: Request,
  schema: z.ZodType<T>,
  operation: (input: T, requestId: string) => Promise<{ version: number }>,
  log: ErrorLogger = () => {},
) {
  return handleApi(
    request,
    async (req, context) => {
      const input = await parseJson(req, schema);
      const value = await operation(input, context.requestId);
      return jsonResponse(value, 200, value.version);
    },
    log,
  );
}
