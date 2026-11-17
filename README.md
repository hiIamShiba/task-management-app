# Task Management App

Personal task management web app, prepared from the [requirements baseline](docs/planning-documentation/00_README.md) dated 17 November 2026. M00–M02 provide verified infrastructure, persistence, and internal API foundations. The web app remains a neutral placeholder; public product flows start in later milestones.

## Local setup

Requirements: Node.js 24.11 or newer in the 24.x line, npm 11.x, and Docker Desktop with the Linux engine running. `.nvmrc` records the runtime used for initial verification. Dependencies are pinned in `package-lock.json`; use `npm ci` for subsequent installs.

```sh
npm ci
npm run setup
npm run db:up
npm run db:provision
npm run db:migrate
npm run dev
```

Open [localhost:3000](http://localhost:3000). `setup` creates `.env` or upgrades M01's exact local defaults/adds missing M02 keys while preserving custom values. Subsequent runs preserve it. Docker publishes PostgreSQL on localhost:5433. Custom ports/credentials require corresponding runtime, migration, and test-admin URLs; see [database setup](database/README.md). Keep `.env` out of version control. The placeholder still builds without a database connection because pools initialize lazily.

`npm run db:down` stops services and retains the volume. For Docker errors, start Docker Desktop's Linux engine and rerun `npm run db:up`. M02 adds seven application tables and a versioned migration; runtime and migration roles are separate.

## Verification

```sh
npm run check
npm run test:unit
npm run test:integration
npx playwright install chromium
npm run test:e2e
```

`check` runs ESLint, route type generation, strict TypeScript, handoff validation, generated OpenAPI drift checks, and Prettier. Third-party `.agents/` tooling is excluded. `test:unit` runs actual API/environment contracts; `test:integration` creates/removes its own random local database and tests migrations, constraints, ownership, concurrency, and rollback. It cannot reset an existing database. `test:e2e` builds/serves on port 3100 and checks desktop/360px scaffold CSS. Use `build` and `start` for a production build yourself.

Production builds explicitly use Next.js's supported Webpack option. On the verified Windows environment, Turbopack's CSS subprocess exits before connecting, even after a clean install and outside the sandbox. Use a normal host terminal for build/browser and Docker checks: the restricted Codex sandbox also blocks a prerender directory operation and Docker access. Development still defaults to Turbopack; if it encounters the same subprocess error, use `npm run dev -- --webpack`. See [M01 evidence](docs/implementation-evidence.md) for diagnosis, exact results, and prerequisites.

Vitest uses UTC and separate unit/integration patterns; empty suites now fail. The GitHub Actions workflow supplies PostgreSQL 18 and runs both suites plus production browser smoke checks. Hosted execution remains unverified because no remote is configured. No complete business story/UAT is claimed by foundation tests.

`npm run format` formats source, setup files, and handoff addenda. The original planning documents are excluded from automatic reformatting; their checklist/index have targeted handoff-status updates while confirmed decisions are preserved.

## Styling

Tailwind CSS v4 is configured through `postcss.config.mjs` and imported in `src/app/globals.css`. Use utility classes directly in component `className` attributes; the scaffold uses `max-w-3xl` as a working example. Keep shared element defaults in `@layer base` so utilities can override them. Add future design tokens with Tailwind's CSS `@theme` directive. See the [official Next.js integration guide](https://tailwindcss.com/docs/installation/framework-guides/nextjs).

## Project layout

| Path                           | Responsibility                                                              |
| ------------------------------ | --------------------------------------------------------------------------- |
| `src/app/`                     | Next.js App Router shell; future UI and `/api/v1` route adapters            |
| `src/server/`                  | Boundary reserved for server-only application and data services             |
| `src/messages/`                | Boundary reserved for keyed Vietnamese and English resources                |
| `database/`                    | Physical schema, restricted-role provisioning, and versioned SQL migrations |
| `workers/`                     | Independent background worker design; no scheduler yet                      |
| `tests/e2e/`                   | Production scaffold smoke checks                                            |
| `docs/planning-documentation/` | Product baseline and evidence-linked handoff checklist                      |
| `docs/pre-development/`        | Prepared engineering/UX/QA drafts and remaining approval/capacity inputs    |
| `docs/project-setup.md`        | Technical setup choices, review findings, and implementation gates          |

Read [the setup review](docs/project-setup.md) before beginning a feature. The SRS governs business behavior; [physical schema](database/schema.md) and [API foundation contracts](docs/api-foundations.md) record the implemented M02 subset. Future logical/API proposals remain design direction.

Follow the [MVP v1 implementation plan](docs/mvp-v1-plan.md) for M00–M18, dependencies, and gates. M00–M02 are complete with [recorded evidence](docs/implementation-evidence.md). M03, the bilingual responsive application shell, is next.

The [pre-development handoff](docs/pre-development/README.md) separates prepared work from approvals, estimates, and business tests still to come. `npm run check:handoff` validates the P0/UAT mapping, translation key/placeholder parity, and local references; it does not claim product acceptance coverage.
