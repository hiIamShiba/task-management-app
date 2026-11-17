# Background worker boundary

This is design guidance only; no worker process or timer is implemented.

Run recurrence generation and notification dispatch independently of browser tabs and web requests. Before implementation, select durable job storage, process lifecycle, retry/backoff, catch-up limits, and observability. PostgreSQL is available locally; a separate Redis service is not assumed.

Both worker and API must use the same transactional domain services. Recheck ownership and list/series cancellation before generation or send. Database uniqueness must protect recurring slots and digest keys under retries. Coordinate locking with list deletion so no stale job resurrects data after the deletion transaction commits. Track external delivery ambiguity explicitly.
