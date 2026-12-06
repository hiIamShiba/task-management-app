import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  errorDefinitions,
  errorEnvelopeSchema,
} from "../../src/contracts/errors.ts";
import copy from "../../docs/pre-development/bilingual-content.json";
import { generateOpenApi } from "../../src/contracts/openapi.ts";
import {
  pageQuerySchema,
  taskCreateSchema,
  taskPatchSchema,
  taskTitlePatchSchema,
  titleSchema,
} from "../../src/contracts/resources.ts";
import { parseJson } from "../../src/server/api/body.ts";
import { ApiError } from "../../src/server/api/errors.ts";
import {
  handleApi,
  jsonResponse,
  MAX_JSON_BYTES,
} from "../../src/server/api/http.ts";
import { createCursorCodec } from "../../src/server/api/pagination.ts";
import { requireVersion } from "../../src/server/api/preconditions.ts";
import { readServerEnvironment } from "../../src/server/env.ts";
import { ownerLockKey } from "../../src/server/db/transaction.ts";
import { testConfiguration } from "../support/disposable-database.mjs";
import { jsonRequest } from "../support/api-harness.ts";

describe("bounded JSON and safe API failures", () => {
  it("accepts only writable task fields and preserves omitted patch values", () => {
    expect(taskCreateSchema.parse({ title: "  Work  " })).toEqual({
      title: "Work",
    });
    expect(taskPatchSchema.parse({ description: null })).toEqual({
      description: null,
    });
    for (const input of [
      {},
      { title: " " },
      { description: "😀".repeat(10_001) },
      { status: "todo", completed_at: null },
    ]) {
      expect(taskPatchSchema.safeParse(input).success).toBe(false);
    }
  });

  it("trims titles and rejects internal fields without echoing their values", async () => {
    expect(
      await parseJson(jsonRequest({ title: "  Work  " }), taskTitlePatchSchema),
    ).toEqual({ title: "Work" });
    const logged: unknown[] = [];
    const response = await handleApi(
      jsonRequest({ title: "work", user_id: "private-owner" }),
      async (req) => jsonResponse(await parseJson(req, taskTitlePatchSchema)),
      (event) => logged.push(event),
    );
    expect(response.status).toBe(422);
    const body = errorEnvelopeSchema.parse(await response.json());
    expect(body.error.message_key).toBe("error.validation");
    expect(body.error.fields._body.message_key).toBe("error.invalidField");
    expect(JSON.stringify([body, logged])).not.toContain("private-owner");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("X-Request-ID")).toBe(body.request_id);
  });

  it.each([
    ["{", "application/json", 400],
    ["{}", "text/plain", 415],
    [JSON.stringify({ title: " " }), "application/json", 422],
  ])(
    "returns keyed errors for malformed input %s",
    async (body, contentType, status) => {
      const request = new Request("http://localhost", {
        method: "POST",
        body,
        headers: { "Content-Type": contentType },
      });
      const response = await handleApi(
        request,
        async (req) => jsonResponse(await parseJson(req, taskTitlePatchSchema)),
        () => {},
      );
      expect(response.status).toBe(status);
      expect(errorEnvelopeSchema.safeParse(await response.json()).success).toBe(
        true,
      );
    },
  );

  it("measures UTF-8 streamed bytes even with missing or lying Content-Length", async () => {
    for (const contentLength of [undefined, "1"]) {
      let cancelled = false;
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(
            new TextEncoder().encode(
              JSON.stringify({ title: "ế".repeat(24000) }),
            ),
          );
        },
        cancel() {
          cancelled = true;
        },
      });
      const request = new Request("http://localhost", {
        method: "POST",
        body: stream,
        duplex: "half",
        headers: {
          "Content-Type": "application/json",
          ...(contentLength ? { "Content-Length": contentLength } : {}),
        },
      } as RequestInit);
      await expect(
        parseJson(request, taskTitlePatchSchema),
      ).rejects.toMatchObject({ code: "PAYLOAD_TOO_LARGE" });
      expect(cancelled).toBe(true);
    }
  });

  it("accepts exactly the byte bound and rejects invalid UTF-8, compressed bodies, and declared oversize", async () => {
    const body = JSON.stringify({ x: "a".repeat(MAX_JSON_BYTES - 8) });
    expect(Buffer.byteLength(body)).toBe(MAX_JSON_BYTES);
    expect(
      await parseJson(
        new Request("http://localhost", {
          method: "POST",
          body,
          headers: { "Content-Type": "application/json; charset=utf-8" },
        }),
        z.strictObject({ x: z.string() }),
      ),
    ).toEqual(JSON.parse(body));
    for (const [payload, headers, code] of [
      [new Uint8Array([0xff]), {}, "BAD_REQUEST"],
      ["{}", { "Content-Encoding": "gzip" }, "UNSUPPORTED_MEDIA_TYPE"],
      [
        "{}",
        { "Content-Length": String(MAX_JSON_BYTES + 1) },
        "PAYLOAD_TOO_LARGE",
      ],
    ] as const) {
      await expect(
        parseJson(
          new Request("http://localhost", {
            method: "POST",
            body: payload,
            headers: { "Content-Type": "application/json", ...headers },
          }),
          z.unknown(),
        ),
      ).rejects.toMatchObject({ code });
    }
  });

  it("generates request IDs and redacts unexpected errors and log metadata", async () => {
    const events: unknown[] = [];
    const request = jsonRequest({}, { "X-Request-ID": "attacker\tvalue" });
    const response = await handleApi(
      request,
      async () => {
        throw new Error("secret password database URL SQL title");
      },
      (event) => events.push(event),
    );
    expect(response.status).toBe(500);
    const body = errorEnvelopeSchema.parse(await response.json());
    expect(body.request_id).toMatch(/^[a-f0-9-]{36}$/);
    expect(events).toEqual([
      { request_id: body.request_id, code: "INTERNAL_ERROR", status: 500 },
    ]);
    expect(JSON.stringify(body)).not.toContain("secret");
    const success = await handleApi(jsonRequest({}), async () =>
      jsonResponse({ version: 2 }, 200, 2),
    );
    expect(success.headers.get("ETag")).toBe('"2"');
    expect(success.headers.get("Cache-Control")).toBe("no-store");
    const limited = await handleApi(
      jsonRequest({}),
      async () => {
        throw new ApiError("RATE_LIMITED", {}, 30);
      },
      () => {},
    );
    expect(limited.status).toBe(429);
    expect(limited.headers.get("Retry-After")).toBe("30");
    expect((await limited.json()).error.params).toEqual({ minutes: 1 });
  });
});

describe("concurrency and pagination contracts", () => {
  it("requires a strong, single bounded version", () => {
    const owner = randomUUID();
    expect(ownerLockKey(owner)).toBe(ownerLockKey(owner.toUpperCase()));
    expect(() => requireVersion(null, 1)).toThrowError(
      expect.objectContaining({ code: "PRECONDITION_REQUIRED" }),
    );
    expect(() => requireVersion('"2"', 1)).toThrowError(
      expect.objectContaining({ code: "VERSION_CONFLICT" }),
    );
    for (const value of [
      "*",
      'W/"1"',
      '"01"',
      '"1", "2"',
      '"2147483648"',
      "1",
    ]) {
      expect(() => requireVersion(value, 1)).toThrowError(
        expect.objectContaining({ code: "VALIDATION_ERROR" }),
      );
    }
    expect(() => requireVersion('"1"', 1)).not.toThrow();
  });
  it("bounds page size and Unicode title length", () => {
    expect(pageQuerySchema.parse({})).toEqual({ limit: 50 });
    expect(pageQuerySchema.parse({ limit: "100" }).limit).toBe(100);
    for (const limit of ["0", "101", "01", "1.5", "1e2"])
      expect(pageQuerySchema.safeParse({ limit }).success).toBe(false);
    expect(titleSchema.safeParse("😀".repeat(200)).success).toBe(true);
    expect(titleSchema.safeParse("😀".repeat(201)).success).toBe(false);
  });
  it("binds signed cursors to owner and canonical filters, rejects tampering", () => {
    const codec = createCursorCodec("test-secret-at-least-32-characters-long");
    const owner = randomUUID();
    const cursor = codec.encode(
      owner,
      { sort: "due_date", search: "work", order: "asc" },
      [null, "2026-11-18", randomUUID()],
    );
    expect(
      codec.decode(cursor, owner, {
        order: "asc",
        search: "work",
        sort: "due_date",
      }),
    ).toHaveLength(3);
    for (const [value, ownerId, filters] of [
      [`x${cursor}`, owner, { sort: "due_date", search: "work", order: "asc" }],
      [
        cursor,
        randomUUID(),
        { sort: "due_date", search: "work", order: "asc" },
      ],
      [cursor, owner, { sort: "priority", search: "work", order: "asc" }],
      ["a".repeat(5000), owner, {}],
    ] as const)
      expect(() => codec.decode(value, ownerId, filters)).toThrowError(
        expect.objectContaining({ code: "VALIDATION_ERROR" }),
      );
  });
  it("generates strict OpenAPI schemas and publishes only implemented paths", () => {
    const api = generateOpenApi();
    expect(api.openapi).toBe("3.1.0");
    expect(Object.keys(api.paths)).toEqual([
      "/notification-preferences",
      "/notifications",
      "/notifications/{id}",
      "/dashboard",
      "/lists",
      "/lists/{id}",
      "/tasks",
      "/tasks/{id}",
      "/recurrence-series",
      "/recurrence-series/{id}",
      "/tasks/{id}/subtasks",
      "/push-subscriptions",
      "/push-subscriptions/{id}",
      "/auth/csrf",
      "/auth/register",
      "/auth/login",
      "/auth/password-reset/request",
      "/auth/password-reset/confirm",
      "/auth/logout",
      "/me",
    ]);
    expect(api.components.schemas.TaskTitlePatch.additionalProperties).toBe(
      false,
    );
    expect(api.components.schemas.TaskTitlePatch.required).toEqual(["title"]);
    expect(
      api.components.responses.PRECONDITION_REQUIRED.description,
    ).toContain("428");
    for (const [, key] of Object.values(errorDefinitions)) {
      expect(copy.en).toHaveProperty(key);
      expect(copy.vi).toHaveProperty(key);
    }
  });
});

describe("environment and destructive-test guard", () => {
  const env = {
    NODE_ENV: "test",
    DATABASE_URL:
      "postgresql://task_app_runtime:runtime@localhost:5433/development",
    MIGRATION_DATABASE_URL:
      "postgresql://task_app_migrator:migrate@localhost:5433/development",
    TEST_DATABASE_ADMIN_URL: "postgresql://admin:admin@localhost:5433/postgres",
    CURSOR_SECRET: "test-key-that-is-at-least-32-characters",
  };
  it("accepts explicit local maintenance configuration and rejects unsafe targets before connecting", () => {
    expect(testConfiguration(env).admin.pathname).toBe("/postgres");
    for (const override of [
      { NODE_ENV: "production" },
      { NODE_ENV: "development" },
      { TEST_DATABASE_ADMIN_URL: undefined },
      {
        TEST_DATABASE_ADMIN_URL:
          "postgresql://admin:admin@localhost:5433/development",
      },
      {
        TEST_DATABASE_ADMIN_URL:
          "postgresql://admin:admin@production.example/postgres",
      },
      {
        TEST_DATABASE_ADMIN_URL:
          "postgresql://admin:admin@localhost:5433/postgres?dbname=development",
      },
      {
        DATABASE_URL:
          "postgresql://task_app_runtime:runtime@otherhost/development",
      },
      {
        MIGRATION_DATABASE_URL:
          "postgresql://admin:admin@localhost:5433/development",
      },
    ])
      expect(() => testConfiguration({ ...env, ...override })).toThrow();
  });
  it("rejects privileged application URLs, invalid pool sizing and unsafe production defaults without leaking configuration", () => {
    expect(readServerEnvironment(env).DB_POOL_MAX).toBe(5);
    for (const override of [
      { DATABASE_URL: "postgresql://admin:secret@localhost/db" },
      {
        DATABASE_URL:
          "postgresql://task_app_runtime:secret@localhost/db?user=admin",
      },
      { DB_POOL_MAX: "0" },
      { CURSOR_SECRET: "short" },
    ]) {
      expect(() => readServerEnvironment({ ...env, ...override })).toThrow(
        "Invalid server environment",
      );
    }
    expect(() =>
      readServerEnvironment({ ...env, NODE_ENV: "production" }),
    ).toThrow("Production database requires verified TLS");
    const production = {
      ...env,
      NODE_ENV: "production",
      DATABASE_URL:
        "postgresql://task_app_runtime:secret@db.example.test/db?sslmode=verify-full",
    };
    expect(readServerEnvironment(production).DATABASE_URL).toBe(
      production.DATABASE_URL,
    );
    expect(() =>
      readServerEnvironment({
        ...production,
        DATABASE_URL: `${production.DATABASE_URL}&sslmode=disable`,
      }),
    ).toThrow("Runtime database SSL mode must be unambiguous");
    expect(() =>
      readServerEnvironment({
        ...production,
        NODE_TLS_REJECT_UNAUTHORIZED: "0",
      }),
    ).toThrow("Production database requires verified TLS");
  });
});
