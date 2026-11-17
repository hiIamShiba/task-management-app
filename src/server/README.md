# Server boundary

Place application services, authorization, validation, and repositories here when feature implementation begins. Mark runtime server modules with `server-only` when adding them. Route handlers in `src/app/api/v1` should remain thin adapters.

Resolve the authenticated owner server-side for every operation. Use shared transactional services from both the API and workers so list deletion, recurrence generation, and reminder cancellation enforce the same invariants. Do not implement a physical schema from the logical draft without refinement.
