# M02 API contracts

[Generated OpenAPI 3.1](openapi.json) derives from `src/contracts` Zod validators. Run `npm run api:generate` after contract edits; `npm run api:check` (in `check` and CI) rejects drift. The initial document has no public paths: M02 delivers schemas/common responses and declares internal task read/title-update seams. Add paths with real endpoints from M04 onward, including auth/Origin/CSRF enforcement.

Task DTOs include server-populated state and nullable fields. Owner identity is never writable or returned in task responses. Internal title mutation accepts exactly `{title}`; unknown keys/null fail. Titles trim at the boundary and allow 1–200 Unicode code points, matching database length checks. Descriptions are nullable/bounded to 10,000 code points. Future PATCH validators distinguish omission (preserve) from explicit null (clear only nullable fields). A response schema does not imply full create/edit support.

Every adapter response uses `Cache-Control: no-store` and a server-generated UUID `X-Request-ID`. Callers cannot choose that ID. Errors are `{error:{code,message_key,params,fields},request_id}`; field entries have keys/parameters. Errors/logs exclude raw SQL, configuration values, input bodies, Zod prose, and driver objects. Keys exist in both baseline language catalogs. Rate-limit errors include `minutes`, with `Retry-After` in seconds when supplied.

JSON requires `application/json` (optional charset), no compression, and ≤65,536 streamed bytes. The parser counts actual UTF-8 bytes even when Content-Length is absent/false, cancels oversized streams, and rejects malformed JSON/UTF-8. Status 400 denotes unreadable input, 413 size, 415 media/encoding, and 422 validation.

Mutable responses return `ETag: "<version>"`. Mutations check ownership/existence under owner lock, lock relevant list/task rows in order, then check If-Match: 428 absent, 422 malformed (weak tags/wildcards/lists/leading zeros unsupported), 409 stale. Missing/other-owner IDs yield identical 404 before version errors. Positive integer versions advance through triggers. A stale write cannot overwrite the current title; audit failure rolls the write back.

Pagination uses limit 50 by default/max 100, `{items,next_cursor}`, and null when exhausted. Cursors are bounded to 4,096 characters. The codec HMAC-SHA256 signs a versioned owner/filter-fingerprint/sort-tuple payload. Callers must pass normalized filters including sort/order; tampering or owner/filter mismatch returns 422. M09 supplies normalization, sort-specific tuples, null/tie behavior, and actual collection SQL. Traversal does not imply snapshot isolation during edits.

The API harness invokes production adapters/services through Request/Response against real PostgreSQL without a public test route. This is boundary integration evidence, not browser/session acceptance. Scaffold E2E checks still cover infrastructure only.
