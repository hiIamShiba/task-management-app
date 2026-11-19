# Persistence foundation

PostgreSQL 18, `pg` 8.23.1, and forward-only versioned SQL migrations through `node-pg-migrate` 9.0.0. [The physical schema](schema.md) records what exists; automation storage arrives in M11–M15. No user-facing feature API is exposed by M02.

## Local setup

```sh
npm run setup
npm run db:up
npm run db:provision
npm run db:migrate
npm run test:integration
```

`setup` upgrades only M01's exact published local admin `DATABASE_URL` to the restricted runtime URL and adds missing M02 keys. It preserves custom values and subsequent runs are unchanged. For custom credentials/ports, set all three URLs explicitly in the ignored `.env`: runtime `DATABASE_URL`, `MIGRATION_DATABASE_URL`, and local maintenance `TEST_DATABASE_ADMIN_URL` ending in `/postgres`. URL-encode passwords. `POSTGRES_USER`/`POSTGRES_PASSWORD` identify the existing local bootstrap administrator; do not use that identity in the application. Example credentials are local only.

`db:provision` creates `task_app_migrator` and `task_app_runtime` if absent, rejects privileged/inherited roles, creates `app`/`app_private`, and removes public schema-creation privileges. It never rotates an existing role password. If credentials change, arrange the password change with the database administrator. Provisioning requires localhost and is disabled with `NODE_ENV=production`; deployment provisioning requires an operator. `db:migrate` uses the migration role, applies pending SQL in one transaction with an advisory lock, and records versions in `app_private.migrations`. Repeating it is a no-op. Migrations are forward-only; recovery requires a corrective migration or verified backup.

The runtime role has application DML, insert/select on metadata-only audit events, and execution on application functions. It cannot create schemas/tables, truncate tables, disable triggers, switch to the migration role, or access migration records. Tables/functions belong to the migration role. Neither application role can create roles/databases or bypass integrity. Future migrations must explicitly grant runtime privileges. The startup helper verifies the connected role before returning its lazy pool. Call `closePool()` on process shutdown and `pool.end()` for injected pools; transaction clients are released in `finally`, and failed rollbacks discard the connection. Production environment validation requires verified database TLS and replacement of the published local cursor secret.

## Disposable integration databases

`test:integration` loads `.env` if present; existing environment variables take precedence, including CI configuration. Vitest sets `NODE_ENV=test`. The harness requires an explicit localhost admin maintenance connection to `/postgres` and matching local migration/runtime URL hosts. Query-string connection overrides are rejected. It creates a fresh `task_app_test_<random UUID>` database, provisions schemas, migrates as the migration role, seeds artificial records, and uses the runtime role for assertions. It never connects to the database named in `DATABASE_URL` or `MIGRATION_DATABASE_URL`; those URLs supply only local role credentials. Cleanup can drop only the random database successfully created by that harness instance. There is no reset/truncate-existing-database command.

Normal completion and failed tests run cleanup. A forcibly killed process may leave a disposable database; confirm its generated name and that no test process uses it before administrator removal. Never expose test administrator credentials to the web process. CI starts a local PostgreSQL 18 service and runs the same integration command; hosted execution remains pending while no Git remote is configured.

`test:e2e` uses the same harness for the production browser suite. The Next.js process receives the disposable runtime URL and an ephemeral authentication secret. The launcher retains the administrator connection for cleanup.

## Verification and boundaries

The suite covers fresh/repeated migrations, runtime privileges, protected Inbox/default preferences, composite ownership, title/state/deadline checks, missing/other-owner 404s, ETag preconditions, concurrent edits, parameterized SQL, redacted audit records, nested-write failure rollback, and transactional cascades. See [implementation evidence](../docs/implementation-evidence.md).

Server-only services derive the owner from the verified session and qualify resource queries by owner. The database runtime role is shared across accounts. Composite foreign keys enforce consistent ownership across related rows. M06 and M08 deliver task and list lifecycle and cycle-safe hierarchy services. The deadline calendar migration adds schedule revisions and immutable occurrence boundaries. [Physical schema](schema.md)
