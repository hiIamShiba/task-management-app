import "server-only";
import type { z } from "zod";
import { ApiError } from "./errors.ts";
import { MAX_JSON_BYTES } from "./http.ts";

export async function requireEmptyBody(request: Request): Promise<void> {
  if (!request.body) return;
  const reader = request.body.getReader();
  try {
    // Next.js supplies a stream even for a POST with zero bytes.
    while (true) {
      const { value, done } = await reader.read();
      if (done) return;
      if (value.byteLength === 0) continue;
      await reader.cancel().catch(() => {});
      throw new ApiError("BAD_REQUEST");
    }
  } catch {
    throw new ApiError("BAD_REQUEST");
  } finally {
    reader.releaseLock();
  }
}

export async function parseJson<T>(
  request: Request,
  schema: z.ZodType<T>,
): Promise<T> {
  if (
    request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
    "application/json"
  )
    throw new ApiError("UNSUPPORTED_MEDIA_TYPE");
  const encoding = request.headers.get("content-encoding");
  if (encoding && encoding !== "identity")
    throw new ApiError("UNSUPPORTED_MEDIA_TYPE");
  const declared = request.headers.get("content-length");
  if (declared !== null) {
    if (!/^\d+$/.test(declared)) throw new ApiError("BAD_REQUEST");
    if (Number(declared) > MAX_JSON_BYTES) {
      await request.body?.cancel().catch(() => {});
      throw new ApiError("PAYLOAD_TOO_LARGE");
    }
  }
  if (!request.body) throw new ApiError("BAD_REQUEST");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_JSON_BYTES) {
        await reader.cancel().catch(() => {});
        throw new ApiError("PAYLOAD_TOO_LARGE");
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError("BAD_REQUEST");
  } finally {
    reader.releaseLock();
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)),
    );
  } catch {
    throw new ApiError("BAD_REQUEST");
  }
  return schema.parse(parsed);
}
