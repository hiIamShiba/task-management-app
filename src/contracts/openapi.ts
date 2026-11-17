import { z } from "zod";
import { errorDefinitions, errorEnvelopeSchema } from "./errors.ts";
import { schemas } from "./resources.ts";

export function generateOpenApi() {
  return {
    openapi: "3.1.0",
    info: {
      title: "Task Management API foundations",
      version: "0.2.0",
      description:
        "M02 shared contracts and internal service schemas. Public paths are added with implemented feature routes in M04 onward.",
    },
    servers: [{ url: "/api/v1" }],
    paths: {},
    "x-internal-services": {
      readTask: {
        output: "#/components/schemas/Task",
        ownership: "authenticated owner; missing and other-owner both 404",
      },
      renameTask: {
        input: "#/components/schemas/TaskTitlePatch",
        output: "#/components/schemas/Task",
        precondition:
          "strong If-Match; 428 missing, 422 malformed, 409 stale; check after owner lock and existence",
      },
    },
    "x-contract-rules": {
      nullability:
        "Responses include nullable fields as null. For future PATCH fields: omitted preserves; null clears only fields explicitly declared nullable. The M02 title-only patch accepts neither null nor unknown fields.",
      pagination:
        "Default 50, max 100. Cursor is opaque, HMAC-signed, owner/filter/sort bound; invalid or mismatched cursors are 422. Collection queries arrive in M09. Traversal does not promise snapshot isolation under edits.",
      concurrency:
        'Mutable resource responses use ETag: "<version>". If-Match accepts exactly one positive integer strong ETag; weak tags, wildcard, and lists are rejected. Missing/other-owner lookup precedes version checks.',
      transport:
        "64 KiB JSON maximum measured from streamed bytes, application/json, server-issued UUID request ID, no-store on success and failure. Auth/Origin/CSRF adapters arrive in M04; internal owner arguments are never accepted from client JSON.",
    },
    components: {
      schemas: Object.fromEntries(
        Object.entries({ ...schemas, Error: errorEnvelopeSchema }).map(
          ([name, schema]) => [
            name,
            z.toJSONSchema(schema, { target: "draft-2020-12", io: "input" }),
          ],
        ),
      ),
      responses: Object.fromEntries(
        Object.entries(errorDefinitions).map(([code, [status, key]]) => [
          code,
          {
            description: `${status} ${key}`,
            headers: {
              "X-Request-ID": { schema: { type: "string", format: "uuid" } },
              "Cache-Control": { schema: { const: "no-store" } },
              ...(status === 429
                ? { "Retry-After": { schema: { type: "integer", minimum: 1 } } }
                : {}),
            },
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/Error" },
              },
            },
          },
        ]),
      ),
    },
  };
}
