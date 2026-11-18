# API contracts

[Generated OpenAPI 3.1](openapi.json) derives from `src/contracts` Zod validators. Run `npm run api:generate` after contract edits. `npm run api:check` rejects drift. Public `/api/v1` routes cover CSRF, registration, login, logout, password recovery, and `/me`.

## Accounts and sessions

Bootstrap with `GET /auth/csrf`, then send the returned value in `X-CSRF-Token` on each mutation with the matching same-origin cookies. The pre-sign-in CSRF cookie lasts ten minutes. A successful login rotates the presented active session and returns the current account and its session-bound CSRF token. A session lasts at most seven days and expires after 24 idle hours. The server revokes it on logout. Changing the shared authentication secret invalidates existing sessions and CSRF tokens.

Registration accepts new and existing email addresses with the same `202` envelope and creates new accounts without a session. The account, Inbox, notification defaults, and encrypted welcome message commit together. Existing accounts receive a queued access message in their saved locale.

`POST /auth/password-reset/request` accepts `{email}` and returns the same `202` envelope for known and unknown addresses. The token hash and encrypted mail for a known account commit before the response. Registration and reset requests each have independent limits of five attempts per normalized address and 20 per peer IP per hour. A failed queue transaction returns a localized `503` with retry copy.

`POST /auth/password-reset/confirm` accepts `{token,password}` and returns `204` after committing the password replacement, revoking all account sessions, and closing outstanding reset links. The token expires 30 minutes after issuance. A used, expired, or unrecognized token returns `422` with `RESET_LINK_INVALID`. On the website, the reset link carries its token in the browser fragment. The page removes that fragment from the current history entry and sends the token only in the confirmation request body. The reset page sends `Referrer-Policy: no-referrer`. [Account mail worker](../workers/README.md)

`GET /me` reads the signed-in account. Use its ETag as `If-Match` on `PATCH /me` to change the display name, language, or IANA timezone. The server uses the verified session to choose the account. A saved locale takes precedence over the anonymous language cookie. Timezone-driven schedule changes follow in M07.

Set `APP_ORIGIN` to the browser-facing origin, including the port if non-default. On HTTPS, configure `AUTH_CLIENT_IP_HEADER` with a dedicated header name and have the reverse proxy replace it with a single validated peer address. Route all application traffic through that proxy. Share the same random `AUTH_SECRET` across web instances. HTTPS uses host-prefixed Secure, HttpOnly, SameSite=Lax cookies. `TASK_APP_LOCAL=1` supports the production-build tests with explicit HTTP and PostgreSQL loopback configuration.

Login limits are 10 failures per normalized address and 30 per peer IP in a 15-minute window. Registration allows five attempts per address and 20 per IP in an hour. PostgreSQL reserves attempts across instances before password hashing and releases a login reservation after valid credentials. The application caps concurrent Argon2id work at four per process. [OWASP password storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)

## Shared resource contracts

Task DTOs include server-populated state and nullable fields. Owner identity is never writable or returned in task responses. Internal title mutation accepts exactly `{title}`; unknown keys/null fail. Titles trim at the boundary and allow 1–200 Unicode code points, matching database length checks. Descriptions are nullable/bounded to 10,000 code points. Future PATCH validators distinguish omission (preserve) from explicit null (clear only nullable fields). A response schema does not imply full create/edit support.

Every adapter response uses `Cache-Control: no-store` and a server-generated UUID `X-Request-ID`. Callers cannot choose that ID. Errors are `{error:{code,message_key,params,fields},request_id}`; field entries have keys/parameters. Errors/logs exclude raw SQL, configuration values, input bodies, Zod prose, and driver objects. Keys exist in both baseline language catalogs. Rate-limit errors include `minutes`, with `Retry-After` in seconds when supplied.

JSON requires `application/json` (optional charset), no compression, and ≤65,536 streamed bytes. The parser counts actual UTF-8 bytes even when Content-Length is absent/false, cancels oversized streams, and rejects malformed JSON/UTF-8. Status 400 denotes unreadable input, 413 size, 415 media/encoding, and 422 validation.

Mutable responses return `ETag: "<version>"`. Mutations check ownership/existence under owner lock, lock relevant list/task rows in order, then check If-Match: 428 absent, 422 malformed (weak tags/wildcards/lists/leading zeros unsupported), 409 stale. Missing/other-owner IDs yield identical 404 before version errors. Positive integer versions advance through triggers. A stale write cannot overwrite the current title; audit failure rolls the write back.

Pagination uses limit 50 by default/max 100, `{items,next_cursor}`, and null when exhausted. Cursors are bounded to 4,096 characters. The codec HMAC-SHA256 signs a versioned owner/filter-fingerprint/sort-tuple payload. Callers must pass normalized filters including sort/order; tampering or owner/filter mismatch returns 422. M09 supplies normalization, sort-specific tuples, null/tie behavior, and actual collection SQL. Traversal does not imply snapshot isolation during edits.

Integration tests invoke production adapters against disposable PostgreSQL databases. The browser suite exercises account and session transport against the production build. [Implementation evidence](implementation-evidence.md)
