# Cloudflare Pages release plan

The [release operations runbook](cloudflare-pages-operations.md) covers the workflow, required configuration, and recovery. Staging and production verification require provisioned resources and owner authorization.

## Hosting decision

Use one public HTTPS hostname on Cloudflare Pages. Serve the build's immutable Next.js assets from Pages. Route dynamic traffic through a Pages Function to an authenticated private Node origin. Keep server-rendered HTML, Server Actions, API routes, and the push service worker on the origin so they retain their application headers. Run the existing automation process as a separate persistent service beside private PostgreSQL 18. Build the assets, web image, and worker from the same commit. The origin host, database provider, region, domain, and budget need owner selection before provisioning.

Cloudflare documents static Next.js exports on Pages and recommends Workers for full-stack Next.js. This split keeps Pages as the public host and preserves the application's existing Node runtime. Prove the split in staging before buying production capacity. [Cloudflare Next.js hosting guide](https://developers.cloudflare.com/pages/framework-guides/nextjs/)

## 1. Audit and harden the backend and database

- Inventory public routes, session cookies, CSRF, password recovery, authorization, rate limits, push endpoints, background jobs, and secret handling. Map each sensitive operation to its required role and tests. Record findings by severity, affected file, fix, and verification.
- Start with the production migration path. The image omits a local environment file, the migration command requires one, and the CLI reads both database URLs even though Compose supplies only the migration URL. Make migrations work with injected credentials, keep role provisioning separate, and run the exact production image twice against a disposable database. The second run should report zero pending migrations.
- Close two security gaps identified in source review. The migration CLI lacks the production runtime's verified-TLS check. Enforce it before connecting and preserve target validation without requiring the runtime password. Password-reset confirmation reaches the database without the application throttle used by reset requests. Bound confirmation traffic and verify legitimate recovery through the public hostname.
- Verify cross-account isolation for reads and mutations using two staging users. The web and worker share a database role. Inspect its grants and table ownership, then narrow privileges where the processes have different needs. Check parameterized queries, reset-token expiry and reuse, session revocation and retention, trusted client IP handling, bounded request bodies, and outbound push destinations. Review dependency advisories and scan tracked history and build artifacts for secrets without publishing sensitive values.
- Require authenticated origin access, enforce the canonical host, overwrite the client-IP header at the trusted boundary, and bypass shared caches for personalized responses. Verify database network restrictions, certificate validation, bounded connection pools, backup retention, and restoration into a separate database. Keep admin and migration credentials out of web and worker environments.
- Release gate: close critical and high findings, run the existing ownership/authentication and worker tests, attach a redacted restore result, and record residual findings with owners. Review the open release items in the M17/M18 documents against the actual release commit.

## 2. Publish and verify the first release

1. Create isolated staging resources and a Pages Direct Upload project. Give previews separate credentials and data. Establish the private origin connection and configure the canonical HTTPS origin, signing and encryption secrets, and a verified mail sender. Configure push keys if push is enabled.
2. Exercise the Pages URL end to end. Verify static chunks, direct links to task pages, streamed redirects, cookies, Server Actions, API writes, recovery email, and worker delivery. Confirm origin protection, cache isolation between two accounts, and that asset URLs from the preceding release still work during rollout and rollback.
3. Record the commit, image digest, asset manifest, and prior good deployment IDs. Apply backward-compatible migrations once, start the matching origin and worker, verify readiness, then publish the matching Pages deployment and check the public hostname. Keep the prior release available through the verification window.
4. Use a dedicated verification mailbox and a unique ordinary account. Provision a random one-use login credential with a short expiry. Consume it atomically on the first successful login, permit that single session for the check, and reject a second login. Through the public site, create, reload, complete, and delete a uniquely marked task. Check logout and session revocation. Use a narrowly scoped operator job for provisioning and teardown.
5. Clean up by the exact verification account ID on success or failure. Include expiry and retryable cleanup for interrupted runs. Verify the account, sessions, reset tokens, and test jobs are unusable or removed. Never put credentials, cookies, or reset links in commits, logs, or screenshots. Record only the release SHA, URL, timestamp, check results, and cleanup status.

## 3. Automate production updates from main

Extend the existing GitHub workflows. CI already runs checks, unit tests, PostgreSQL integration tests, and browser tests. The manual release workflow builds an image and optionally checks a deployed URL. Reuse these jobs and the existing smoke script.

- Require passing checks for the exact release SHA. Give pull requests isolated test resources. Restrict production secrets to the deployment job on protected main. Pin third-party actions and give the Pages token only the necessary account permissions. Bind smoke checks to the configured production origin.
- On a push to main, build once and retain the signed-off image digest and Pages assets. Serialize production releases, finish any migration already in flight, and prevent an older queued release from replacing a newer one. Use a single deployment workflow for Pages and origin releases. [Cloudflare Direct Upload with CI](https://developers.cloudflare.com/pages/how-to/use-direct-upload-with-continuous-integration/)
- Deploy in the order rehearsed above. Check public health and readiness, authenticated task persistence, worker progress, and verifier cleanup. Record GitHub deployment status and link the release SHA to the Cloudflare deployment and image digest.
- Exercise a failed staging release. Restore the previous compatible Pages deployment, origin image, and worker image together. Keep database migrations additive across that rollback window. Handle destructive schema changes in a later release after backup and restore verification.
- Acceptance: demonstrate that a failing commit cannot publish, a passing merge deploys exactly once, and the production smoke result and rollback target are visible from the deploying commit.

## Reviewable implementation commits

| Commit subject                                                         | Evidence for review                                                      |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `docs(security): record backend and database audit`                    | Findings, affected paths, test coverage, and release gates               |
| `fix(db): run production migrations with injected credentials`         | Fresh database and repeat migration from the release image               |
| `fix(security): <specific audited issue>`                              | One fix and its regression coverage per independently reviewable finding |
| `feat(deploy): serve Pages assets and route to the private origin`     | Staging route, cache, worker, and rollback checks                        |
| `test(release): verify production with an expiring single-use account` | Successful run, reuse denial, and interrupted-run cleanup                |
| `ci(deploy): release verified main commits to Cloudflare Pages`        | Successful deployment and failed-check rehearsal                         |
| `docs(ops): record first production release and rollback targets`      | Redacted live results, release IDs, and teardown status                  |
