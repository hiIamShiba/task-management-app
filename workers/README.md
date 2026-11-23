# Durable worker

After `npm run setup` and `npm run db:migrate`, run `npm run worker:run` in a separate terminal. Use `npm run worker:run -- --once` for one iteration. The entry point generates weekly and monthly occurrences, processes Daily Summaries, and captures account mail locally. `npm run mail:dispatch` runs an account mail batch and accepts `-- --watch`.

A recurrence job becomes eligible at the previous occurrence's original due boundary. Each transaction processes up to 100 slots for one series and checks a 500 ms elapsed-time budget between slots. It completes at least one eligible slot before immediately requeuing any remaining catch-up. For monthly rules, the worker applies the stored missing-day policy and reserves each distinct effective date once. Keep the worker running to finish the backlog and maintain the next occurrence.

Run the web app and worker with the same `DATABASE_URL`, `APP_ORIGIN`, and `MAIL_OUTBOX_KEY`. Setup generates a local 32-byte hex key for the outbox. Keep the production key separate from `AUTH_SECRET` and distribute it through secret management. Drain the queue before rotating the key so pending messages can still be decrypted.

The bundled adapter requires loopback HTTP and a loopback database. It writes one JSON capture per accepted job to `.local-mail/` or the dedicated directory set by `MAIL_CAPTURE_DIR`. Use the `text` field to open links manually. Keep the capture directory private and outside served or synced folders. The worker removes expired captures while watching or on its next run. Captures are local development mail.

The dispatcher leases one due job at a time, calls the adapter outside the database transaction, and records the outcome. A provider has up to ten seconds to respond. Explicit temporary failures retry after one minute and then five minutes, within the original expiry. A rejection or exhausted retry becomes `failed`. An exception, timed-out call, or interrupted lease becomes `unknown` and ends automatic attempts. An account job expires after 24 hours and a reset job expires with its token after 30 minutes. Terminal transitions in PostgreSQL purge the encrypted payload. An accepted state records acceptance by the configured adapter.

## Daily Summary

The worker plans summaries for each account's current local day. After downtime it can deliver today's summary late, until local midnight. It uses one job identity per account and local date. Preference and timezone changes replan pending work in the same transaction. A completed date keeps its job identity and does not send again when settings change.

The in-app channel works independently of Web Push configuration and browser permission. Summary push requires the saved summary-push setting and an active browser subscription. The push displays group counts and links to the notification center, or to Today for push-only accounts. Device retry and ambiguous delivery use the same handoff rules as deadline reminders.

## Deadline push

Set the same Web Push configuration on the app and worker. Generate a VAPID key pair with `npx --no-install web-push generate-vapid-keys`. Set `PUSH_VAPID_PUBLIC_KEY`, `PUSH_VAPID_PRIVATE_KEY`, and `PUSH_VAPID_SUBJECT` to the public key, private key, and a `mailto:` or HTTPS contact. Set `PUSH_ENCRYPTION_KEYS` to a JSON object mapping key versions to distinct 32-byte hex secrets. `PUSH_ENCRYPTION_VERSION` selects the key used for writes. The app exposes only the public VAPID key to browsers. Leaving the Web Push settings empty keeps device enrollment unavailable.

For encryption key rotation, add the new key to the keyring and set its version active in both processes. Run `npm run push:rotate-keys` while both versions are available. A second run should report zero. Retire the old key after all active subscriptions use the new version. VAPID is separate from subscription encryption. Browsers bind subscriptions to the VAPID public key and must re-enroll when it changes.

The worker encrypts push messages for the browser and connects directly to an allowed provider over HTTPS. It validates resolved addresses before dialing and rejects redirects. Provider acceptance is recorded per device. A provider can accept a message before the worker records the result. The worker marks that ambiguous outcome as unknown and suppresses retries to the affected device.

Reminders with a lead time expire at their deadline. At-due reminders have a five-second handoff window to allow for worker polling. The worker skips already-past fire times during scheduling and revalidates the task revision and completion state when it dispatches. Test runs use local fake transports and Chromium's service-worker protocol. M17 verifies live delivery on supported browsers. [Implementation evidence](../docs/implementation-evidence.md)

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

The worker supports `MAIL_PROVIDER=resend` via [provider.ts](../src/server/mail/provider.ts) implementing the [Mail port](../src/server/ports.ts) with a verified sender (`MAIL_FROM`), a sending-scoped API key (`MAIL_API_KEY`), outbound HTTPS without redirects, and the stable job UUID as `Idempotency-Key`. It sends plain-text recovery and account messages without link tracking, respects the supplied abort signal, returns `retryable` only on `429`/`503`, and classifies ambiguous replies (`5xx`, `3xx`, timeouts, network errors) as `unknown`. Exclude request bodies, addresses, message content, credentials, and reset links from application, proxy, and provider logs. Live staging mailbox receipt remains pending owner provider credentials and deployment authorization.
