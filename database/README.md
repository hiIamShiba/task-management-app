# Database preparation

`compose.yaml` provides an empty PostgreSQL 18 database. No application schema, ORM, seed users, or migrations have been generated. Local credentials live in the ignored root `.env` file.

Before the first migration, refine [the logical model](../docs/planning-documentation/05_Data_Model.md), choose migration tooling, and document ownership, cascade, and worker locking constraints. Date-only values must remain calendar dates; absolute timestamps use UTC, and recurring calendars use an IANA timezone.

Plan integration tests for cross-user access, same-owner/list parent-child integrity, recursive completion, unique recurring slots, digest idempotency, and concurrent list deletion versus a stale job. Use a separate disposable database for tests. Never point destructive test setup at development or production data.
