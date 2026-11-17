# Implementation evidence

This index records executed milestone checks. Product acceptance remains governed by the [MVP v1 plan](mvp-v1-plan.md) and [acceptance traceability](pre-development/test-traceability.json).

## M01 — Reproducible verification baseline

**Status:** complete on 18 November 2026 (Asia/Saigon). **Branch:** `codex/m01-verification-baseline`. **Base revision:** `f8c4064` (MVP implementation plan). The M01 code and this record are delivered together in the commit titled `fix: restore reproducible M01 verification baseline`. Resolve its exact revision with:

```sh
git log -1 --format=%H -- docs/implementation-evidence.md
```

### Diagnosis and correction

- The original `next build` failed in `src/app/globals.css` while Turbopack started its PostCSS evaluation process: “node process exited before we could connect to it with exit code: 0.” It reproduced inside and outside the Codex Windows sandbox, and again outside it after a fresh dependency install. Raising sandbox permissions and reinstalling dependencies did not resolve this failure.
- `npm ci` independently rejected the original lockfile for a missing `@emnapi/wasi-threads@2.2.0` entry. Reconciliation with `npm install --package-lock-only --ignore-scripts` exposed a second missing `@emnapi/core@2.0.0-beta.2` entry; a second reconciliation completed the optional dependency graph. The repaired lockfile passes an ordinary `npm ci`. Direct dependency versions are unchanged; this is not a framework upgrade.
- Production builds now explicitly use `next build --webpack`, the [supported Next.js 16 opt-out](https://nextjs.org/docs/app/guides/upgrading/version-16#opting-out-of-turbopack). The same application, CSS, PostCSS configuration, and runtime compile and render successfully through Webpack, including after removing the generated `.next` directory. This isolates the observed failure to the Turbopack CSS subprocess path in this Windows environment; its underlying upstream/runtime cause is not proven, and Turbopack is not claimed repaired.
- A separate sandbox restriction blocked Webpack prerender output with `EPERM` creating `.next/server/app/_global-error.segments/_global-error`. Build/browser verification therefore ran with normal host permissions. Docker named-pipe access and host TCP connections also required host permissions. This execution prerequisite is distinct from the Turbopack failure, which persisted with host permissions.
- Installed third-party skill scripts under `.agents/` caused 17 lint warnings. App linting/formatting now exclude that tooling; formatting also excludes its generated `skills-lock.json`. Those existing untracked files were not edited or included in M01.
- The smoke suite now checks compiled Tailwind `max-w-3xl`, base padding, and body margin, alongside HTTP status, title, visible content, runtime errors, and overflow. A successful unstyled placeholder cannot satisfy these CSS assertions.

### Environment and executed results

Windows 11, PowerShell, Node.js **24.11.0**, npm **11.6.1**, Next.js **16.4.6**, Playwright **1.65.1** with its Chromium installation, and PostgreSQL **18.7** through Docker Desktop's Linux engine. `.nvmrc`, the package manifest, and the lockfile remain the runtime/dependency sources of truth. Local port 3100 was available for the production smoke server; PostgreSQL was published at localhost:5433.

| Command / check                                         | Result                                                                                                          |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `npm ci`                                                | Passed after lockfile repair: 481 packages installed, 488 audited, zero reported vulnerabilities.               |
| `npm run setup` (twice)                                 | Passed; existing ignored `.env` preserved both times.                                                           |
| `npm run check`                                         | Passed: ESLint, framework type generation, TypeScript, handoff integrity, and formatting.                       |
| `npm run test:unit`                                     | Exit 0; **no test files**. Empty-suite allowance is still explicit; no unit/business coverage is claimed.       |
| `npx playwright install chromium`                       | Passed; pinned browser available.                                                                               |
| `npm run test:e2e`                                      | Passed production build/start and **2/2** Chromium smoke tests: desktop and 360 × 800 mobile.                   |
| Fresh `.next`, then `npm run test:e2e`                  | Passed again: production build and **2/2** smoke checks without an existing build cache.                        |
| `docker compose up -d --wait postgres`                  | Passed; existing local database healthy, persistent volume retained.                                            |
| Host TCP + authenticated SQL below                      | Passed through the configured host port; SQL returned `1`.                                                      |
| `git check-ignore .env node_modules .next test-results` | All four ignored. No secrets or generated artifacts included.                                                   |
| Hosted CI                                               | **Not run:** `git remote -v` is empty. Workflow uses the same install/setup/check/unit/browser/build procedure. |

Database checks, without printing credentials (PowerShell for Docker Desktop, with default port 5433):

```powershell
docker compose exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -c "SELECT current_database(), current_user, version();"'
docker compose exec -T postgres sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" psql -h host.docker.internal -p 5433 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -c "SELECT 1 AS connectivity;"'
node --env-file=.env --input-type=module -e "import { createConnection } from 'node:net'; const database = new URL(process.env.DATABASE_URL); const connection = createConnection({ host: database.hostname, port: Number(database.port || 5432) }); connection.setTimeout(5000); connection.on('connect', () => { console.log('PostgreSQL host TCP connection succeeded.'); connection.end(); }); connection.on('timeout', () => { console.error('PostgreSQL host TCP connection timed out.'); connection.destroy(); process.exitCode = 1; }); connection.on('error', (error) => { console.error(error.code); process.exitCode = 1; });"
```

No application SQL tables or migration tooling are introduced. Database ownership/integration tests and a CI database service belong to M02.

### Review and remaining scope

From a fresh checkout in a normal host terminal, run:

```sh
npm ci
npm run setup
npm run db:up
npm run check
npm run test:unit
npx playwright install chromium
npm run test:e2e
```

On Linux CI, install Chromium system dependencies with `npx playwright install --with-deps chromium`, as configured in the workflow. The workflow's Ubuntu execution remains unverified until a remote is configured.

For owner review, run `npm start` after the build and open [localhost:3000](http://localhost:3000). Expect the foundation placeholder, constrained desktop content width, and no horizontal overflow at 360px. Owner visual review is **not recorded as performed**; the current browser evidence is automated. Playwright stops its own port-3100 server after tests; the local PostgreSQL service remains available.

Evidence maps to `SETUP-SMOKE` in [test-traceability.json](pre-development/test-traceability.json) and [tests/e2e/setup.spec.ts](../tests/e2e/setup.spec.ts). **No AT-01–AT-17 or UAT-01–UAT-26 is complete.** Authentication, tasks, bilingual product UI, and all other business functionality remain pending. M02 is next. The dev command still uses Next.js's default Turbopack; if the same subprocess error occurs there, use the supported `npm run dev -- --webpack` option. M01 verifies production execution only.
