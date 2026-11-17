# Server boundary

All runtime modules here import `server-only`. Next.js rejects client imports; Vitest alone aliases the marker to a test shim. Shared wire validators/OpenAPI generation live in `src/contracts` and contain no database access.

`env.ts` validates configuration without echoing secrets. `db/pool.ts` provides lazy, privilege-checked pool initialization and explicit shutdown. `db/transaction.ts` pins one client, takes the stable transaction-level owner advisory lock, commits or rolls back, and always releases/discards the client. Acquire that lock before resource row locks; `lockOwnedResources` sorts IDs and applies lists → tasks ordering. Extend the order with series/jobs in later milestones. External I/O does not belong inside SQL transactions.

`repositories/tasks.ts` contains parameterized owner-qualified SQL and maps dates/timestamps to validated wire DTOs. `services/tasks.ts` demonstrates internal read and title mutation with ownership, locked version checks, and an atomic metadata-only audit write. These internal seams are exercised by the API harness; they are not public feature endpoints and do not supply authentication. M04 derives owners from verified server sessions; never accept owner identity from client input.

`api/` supplies bounded JSON, keyed errors, safe request metadata, no-store responses, strong ETags/If-Match, and signed owner/filter-bound cursors. Missing and other-owned resources both produce 404; owned mutations require If-Match (428 missing, 409 stale, 422 malformed). `ports.ts` defines injectable Clock/Calendar/Mail/Push boundaries. Fakes under `tests/support` do not prove real calendar/provider behavior.

See [database setup](../../database/README.md), [physical schema](../../database/schema.md), [API foundations](../../docs/api-foundations.md), and [evidence](../../docs/implementation-evidence.md). Full lifecycle services, calendar resolution, worker cancellation, and authenticated public routes remain in their planned milestones.
