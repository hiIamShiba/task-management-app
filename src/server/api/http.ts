import "server-only";
import { randomUUID } from "node:crypto";
import { normalizeError } from "./errors.ts";

export const MAX_JSON_BYTES = 65_536;
export type RequestContext = { requestId: string };
export type ErrorLogger = (event: {
  request_id: string;
  code: string;
  status: number;
}) => void;

export function jsonResponse(value: unknown, status = 200, version?: number) {
  const headers = new Headers({ "Cache-Control": "no-store" });
  if (version !== undefined) headers.set("ETag", `"${version}"`);
  return Response.json(value, { status, headers });
}

export async function handleApi(
  request: Request,
  handler: (request: Request, context: RequestContext) => Promise<Response>,
  log: ErrorLogger = (event) => console.error(JSON.stringify(event)),
): Promise<Response> {
  const requestId = randomUUID();
  let response: Response;
  try {
    response = await handler(request, { requestId });
  } catch (error) {
    const safe = normalizeError(error);
    log({ request_id: requestId, code: safe.code, status: safe.status });
    const params =
      safe.code === "RATE_LIMITED"
        ? { minutes: Math.max(1, Math.ceil((safe.retryAfter ?? 60) / 60)) }
        : {};
    response = jsonResponse(
      {
        error: {
          code: safe.code,
          message_key: safe.messageKey,
          params,
          fields: safe.fields,
        },
        request_id: requestId,
      },
      safe.status,
    );
    if (safe.retryAfter !== undefined)
      response.headers.set("Retry-After", String(safe.retryAfter));
  }
  // Clone to support handlers that return immutable Response headers.
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "no-store");
  headers.set("X-Request-ID", requestId);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
