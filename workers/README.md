# Account mail worker

After `npm run setup` and `npm run db:migrate`, run `npm run mail:dispatch` to process a batch of up to 25 due jobs. Add `-- --watch` to keep polling in a separate terminal. Run the web app and worker with the same `DATABASE_URL`, `APP_ORIGIN`, and `MAIL_OUTBOX_KEY`. Setup generates a local 32-byte hex key for the outbox. Keep the production key separate from `AUTH_SECRET` and distribute it through secret management. Drain the queue before rotating the key so pending messages can still be decrypted.

The bundled adapter requires loopback HTTP and a loopback database. It writes one JSON capture per accepted job to `.local-mail/` or the dedicated directory set by `MAIL_CAPTURE_DIR`. Use the `text` field to open links manually. Keep the capture directory private and outside served or synced folders. The worker removes expired captures while watching or on its next run. Captures are local development mail.

The dispatcher leases one due job at a time, calls the adapter outside the database transaction, and records the outcome. A provider has up to ten seconds to respond. Explicit temporary failures retry after one minute and then five minutes, within the original expiry. A rejection or exhausted retry becomes `failed`. An exception, timed-out call, or interrupted lease becomes `unknown` and ends automatic attempts. An account job expires after 24 hours and a reset job expires with its token after 30 minutes. Terminal transitions in PostgreSQL purge the encrypted payload. An accepted state records acceptance by the configured adapter.

## Provider integration for M17

Implement the [Mail port](../src/server/ports.ts) with a verified sender and domain, a provider credential scoped to sending, outbound TLS, and support for the stable job UUID as an idempotency key. Respect the supplied abort signal and return `retryable` only when the provider establishes that the message was not accepted. Classify ambiguous replies as `unknown`. Use the configured HTTPS app origin and disable click tracking or link rewriting on recovery mail. Exclude request bodies, addresses, message content, credentials, and reset links from application, proxy, and provider logs. Verify both templates and real mailbox receipt with the selected provider in M17.

## Future automation

Run recurrence generation and notification dispatch independently of browser tabs and web requests. Before implementation, select durable job storage, process lifecycle, retry/backoff, catch-up limits, and observability. PostgreSQL is available locally; a separate Redis service is not assumed.

Both worker and API must use the same transactional domain services. Recheck ownership and list/series cancellation before generation or send. Database uniqueness must protect recurring slots and digest keys under retries. Coordinate locking with list deletion so no stale job resurrects data after the deletion transaction commits. Track external delivery ambiguity explicitly.
