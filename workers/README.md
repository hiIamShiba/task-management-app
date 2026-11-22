# Durable worker

After `npm run setup` and `npm run db:migrate`, run `npm run worker:run` in a separate terminal. Use `npm run worker:run -- --once` for one iteration. The entry point generates weekly and monthly occurrences and captures account mail locally. `npm run mail:dispatch` runs an account mail batch and accepts `-- --watch`.

A recurrence job becomes eligible at the previous occurrence's original due boundary. Each transaction processes up to 100 slots for one series, then immediately requeues any remaining catch-up. For monthly rules, the worker applies the stored missing-day policy and reserves each distinct effective date once. Keep the worker running to finish the backlog and maintain the next occurrence.

Run the web app and worker with the same `DATABASE_URL`, `APP_ORIGIN`, and `MAIL_OUTBOX_KEY`. Setup generates a local 32-byte hex key for the outbox. Keep the production key separate from `AUTH_SECRET` and distribute it through secret management. Drain the queue before rotating the key so pending messages can still be decrypted.

The bundled adapter requires loopback HTTP and a loopback database. It writes one JSON capture per accepted job to `.local-mail/` or the dedicated directory set by `MAIL_CAPTURE_DIR`. Use the `text` field to open links manually. Keep the capture directory private and outside served or synced folders. The worker removes expired captures while watching or on its next run. Captures are local development mail.

The dispatcher leases one due job at a time, calls the adapter outside the database transaction, and records the outcome. A provider has up to ten seconds to respond. Explicit temporary failures retry after one minute and then five minutes, within the original expiry. A rejection or exhausted retry becomes `failed`. An exception, timed-out call, or interrupted lease becomes `unknown` and ends automatic attempts. An account job expires after 24 hours and a reset job expires with its token after 30 minutes. Terminal transitions in PostgreSQL purge the encrypted payload. An accepted state records acceptance by the configured adapter.

## Supervision

Run the worker independently of the web process under a supervisor that restarts on failure. Give shutdown time to finish its in-flight provider request and PostgreSQL writes. On SIGINT or SIGTERM it stops claiming work, finishes the current attempt, and closes its pool. It logs `WORKER_STARTED`, a `WORKER_HEARTBEAT` every 30 seconds, and `WORKER_STOPPED`. A fatal worker error exits nonzero. Use direct or session-pooled PostgreSQL connections that preserve backend identity across transactions. Apply migrations before starting the new web and worker versions.

## Recover a stopped worker's handoff

List guards with the restricted runtime role. Inspect the worker UUID in the supervisor logs and verify that the exact worker process is stopped before resolving its guard.

```sql
SELECT worker_id, user_id, job_id, lease_token, started_at
FROM app.notification_handoffs
ORDER BY started_at;
```

```sh
npm run worker:resolve-handoff -- --worker-stopped WORKER_ID USER_ID JOB_ID LEASE_TOKEN
```

The command checks the exact identity under the owner lock, records the device as `unknown`, and clears the guard atomically. Other eligible devices can proceed. The ambiguous request can already have been accepted by the provider, so the worker suppresses retries to that device. [M11 protocol and evidence](../docs/m11-worker-spike.md)

## Provider integration for M17

Implement the [Mail port](../src/server/ports.ts) with a verified sender and domain, a provider credential scoped to sending, outbound TLS, and support for the stable job UUID as an idempotency key. Respect the supplied abort signal and return `retryable` only when the provider establishes that the message was not accepted. Classify ambiguous replies as `unknown`. Use the configured HTTPS app origin and disable click tracking or link rewriting on recovery mail. Exclude request bodies, addresses, message content, credentials, and reset links from application, proxy, and provider logs. Verify both templates and real mailbox receipt with the selected provider in M17.
