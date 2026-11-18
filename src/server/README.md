# Server boundary

All runtime modules here import `server-only`. Next.js rejects client imports; Vitest alone aliases the marker to a test shim. Shared wire validators/OpenAPI generation live in `src/contracts` and contain no database access.

`env.ts` validates configuration without echoing secrets. `db/pool.ts` provides lazy, privilege-checked pool initialization and explicit shutdown. `db/transaction.ts` pins one client, takes the stable transaction-level owner advisory lock, commits or rolls back, and always releases/discards the client. Acquire that lock before resource row locks; `lockOwnedResources` sorts IDs and applies lists → tasks ordering. Extend the order with series/jobs in later milestones. External I/O does not belong inside SQL transactions.

`auth/` handles credential hashing, session lifecycle, CSRF verification, and shared rate limits. Verify sessions at the page or API boundary before reading owner data. Derive owner identifiers from that session. [API contracts](../../docs/api-foundations.md)

`repositories/tasks.ts` and `repositories/lists.ts` contain parameterized owner-qualified SQL. Task and list services lock versions inside owner transactions, and the API revalidates sessions before writes inside those transactions. `services/resource-deletion.ts` runs the shared cancellation hook before the database cascade and writes the audit record before commit.

`api/` supplies bounded JSON, keyed errors, safe request metadata, no-store responses, strong ETags/If-Match, and signed owner/filter-bound cursors. Missing and other-owned resources both produce 404; owned mutations require If-Match (428 missing, 409 stale, 422 malformed). `ports.ts` defines injectable Clock/Calendar/Mail/Push boundaries. Fakes under `tests/support` do not prove real calendar/provider behavior.

See [database setup](../../database/README.md), [physical schema](../../database/schema.md), and [implementation evidence](../../docs/implementation-evidence.md).
