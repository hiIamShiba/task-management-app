# Task Management App

Personal task management web app based on the [requirements baseline](docs/planning-documentation/00_README.md). M03 adds a responsive Vietnamese and English shell preview with sample tasks, an editor, and interface states. Account and task data will arrive in later milestones.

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

Open [localhost:3000](http://localhost:3000) to review the shell. You can run `npm run dev -- --webpack` on its own after installing dependencies because the preview uses local sample data. The full setup creates or upgrades `.env` while preserving custom values. Docker publishes PostgreSQL on localhost:5433. See [database setup](database/README.md) for custom connections. Keep `.env` out of Git.

`npm run db:down` stops services and retains the volume. For Docker errors, start Docker Desktop's Linux engine and rerun `npm run db:up`. M02 adds seven application tables and a versioned migration; runtime and migration roles are separate.

## Verification

```sh
npm run check
npm run test:unit
npm run test:integration
npx playwright install chromium
npm run test:e2e
```

`check` runs ESLint, route type generation, strict TypeScript, handoff validation, generated OpenAPI drift checks, and Prettier. `test:unit` covers API, environment, and localization contracts. `test:integration` creates and removes its own random local database to test migrations, constraints, ownership, concurrency, and rollback. `test:e2e` builds and serves on port 3100 and checks the production shell at 360px, 768px, and desktop widths.

Production builds explicitly use Next.js's supported Webpack option. On the verified Windows environment, Turbopack's CSS subprocess exits before connecting, even after a clean install and outside the sandbox. Use a normal host terminal for build/browser and Docker checks: the restricted Codex sandbox also blocks a prerender directory operation and Docker access. Development still defaults to Turbopack; if it encounters the same subprocess error, use `npm run dev -- --webpack`. See [M01 evidence](docs/implementation-evidence.md) for diagnosis, exact results, and prerequisites.

Vitest uses UTC and separate unit/integration patterns; empty suites now fail. The GitHub Actions workflow supplies PostgreSQL 18 and runs both suites plus production browser smoke checks. Hosted execution remains unverified because no remote is configured. No complete business story/UAT is claimed by foundation tests.

`npm run format` formats source, setup files, and handoff addenda. The original planning documents are excluded from automatic reformatting; their checklist/index have targeted handoff-status updates while confirmed decisions are preserved.

## Styling

Tailwind CSS v4 is configured through `postcss.config.mjs` and imported in `src/app/globals.css`. The shell uses semantic CSS properties for light and dark palettes. Keep shared element defaults in `@layer base` so utilities can override them. See the [official Next.js integration guide](https://tailwindcss.com/docs/installation/framework-guides/nextjs).

## Project layout

| Path                           | Responsibility                                                              |
| ------------------------------ | --------------------------------------------------------------------------- |
| `src/app/`                     | Next.js App Router shell; future UI and `/api/v1` route adapters            |
| `src/server/`                  | Boundary reserved for server-only application and data services             |
| `src/messages/`                | Runtime Vietnamese and English catalogs and formatters                      |
| `database/`                    | Physical schema, restricted-role provisioning, and versioned SQL migrations |
| `workers/`                     | Independent background worker design; no scheduler yet                      |
| `tests/e2e/`                   | Production browser smoke and shell interaction checks                       |
| `docs/planning-documentation/` | Product baseline and evidence-linked handoff checklist                      |
| `docs/pre-development/`        | Prepared engineering/UX/QA drafts and remaining approval/capacity inputs    |
| `docs/project-setup.md`        | Technical setup choices, review findings, and implementation gates          |

Read [the setup review](docs/project-setup.md) before beginning a feature. The SRS governs business behavior; [physical schema](database/schema.md) and [API foundation contracts](docs/api-foundations.md) record the implemented M02 subset. Future logical/API proposals remain design direction.

Follow the [MVP v1 implementation plan](docs/mvp-v1-plan.md) for milestones and exit gates. M00–M03 are complete with [recorded evidence](docs/implementation-evidence.md). M04, accounts and sessions, is next.

The [pre-development handoff](docs/pre-development/README.md) separates prepared work from approvals, estimates, and business tests still to come. `npm run check:handoff` validates the P0/UAT mapping, translation key/placeholder parity, and local references; it does not claim product acceptance coverage.
