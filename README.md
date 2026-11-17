# Task Management App

Personal task management web app, prepared from the [requirements baseline](docs/planning-documentation/00_README.md) dated 17 November 2026. This checkout contains development infrastructure and a neutral framework placeholder. Product implementation has not started.

## Local setup

Requirements: Node.js 24.11 or newer in the 24.x line, npm 11.x, and Docker Desktop with the Linux engine running. `.nvmrc` records the runtime used for initial verification. Dependencies are pinned in `package-lock.json`; use `npm ci` for subsequent installs.

```sh
npm ci
npm run setup
npm run db:up
npm run dev
```

Open [localhost:3000](http://localhost:3000). `setup` copies `.env.example` to `.env` without replacing an existing file. The scaffold can run without PostgreSQL until database features are implemented. Docker binds PostgreSQL to localhost port 5433 to avoid the usual local 5432 conflict. If changing database credentials or port in `.env`, also update `DATABASE_URL`. Keep `.env` out of version control.

`npm run db:down` stops local services and retains the database volume. For Docker connection errors, start Docker Desktop, wait for the Linux engine to become ready, and rerun `npm run db:up`. No application tables or migrations exist yet.

## Verification

```sh
npm run check
npm run test:unit
npx playwright install chromium
npm run test:e2e
```

`check` runs ESLint, framework route type generation, strict TypeScript checks, handoff document validation, and Prettier. Installed third-party tooling under `.agents/` is excluded from app linting and formatting. `test:e2e` builds and serves the production app on port 3100, then checks the scaffold and compiled CSS in desktop Chromium and at 360px mobile width. The port must be available. Use `npm run build` and `npm start` to run a production build yourself.

Production builds explicitly use Next.js's supported Webpack option. On the verified Windows environment, Turbopack's CSS subprocess exits before connecting, even after a clean install and outside the sandbox. Use a normal host terminal for build/browser and Docker checks: the restricted Codex sandbox also blocks a prerender directory operation and Docker access. Development still defaults to Turbopack; if it encounters the same subprocess error, use `npm run dev -- --webpack`. See [M01 evidence](docs/implementation-evidence.md) for diagnosis, exact results, and prerequisites.

Vitest is configured for future unit tests with UTC as the default test timezone. `test:unit` explicitly allows an empty suite during setup; it does not indicate that any business rules have been tested. Browser smoke checks verify infrastructure only. The GitHub Actions workflow runs the same checks once this folder is hosted in a GitHub repository.

`npm run format` formats source, setup files, and handoff addenda. The original planning documents are excluded from automatic reformatting; their checklist/index have targeted handoff-status updates while confirmed decisions are preserved.

## Styling

Tailwind CSS v4 is configured through `postcss.config.mjs` and imported in `src/app/globals.css`. Use utility classes directly in component `className` attributes; the scaffold uses `max-w-3xl` as a working example. Keep shared element defaults in `@layer base` so utilities can override them. Add future design tokens with Tailwind's CSS `@theme` directive. See the [official Next.js integration guide](https://tailwindcss.com/docs/installation/framework-guides/nextjs).

## Project layout

| Path                           | Responsibility                                                           |
| ------------------------------ | ------------------------------------------------------------------------ |
| `src/app/`                     | Next.js App Router shell; future UI and `/api/v1` route adapters         |
| `src/server/`                  | Boundary reserved for server-only application and data services          |
| `src/messages/`                | Boundary reserved for keyed Vietnamese and English resources             |
| `database/`                    | Database and migration guidance; no physical schema yet                  |
| `workers/`                     | Independent background worker design; no scheduler yet                   |
| `tests/e2e/`                   | Production scaffold smoke checks                                         |
| `docs/planning-documentation/` | Product baseline and evidence-linked handoff checklist                   |
| `docs/pre-development/`        | Prepared engineering/UX/QA drafts and remaining approval/capacity inputs |
| `docs/project-setup.md`        | Technical setup choices, review findings, and implementation gates       |

Read [the setup review](docs/project-setup.md) before beginning a feature. The SRS governs business behavior; the draft API and logical data model remain proposals.

Follow the [MVP v1 implementation plan](docs/mvp-v1-plan.md) for milestones M00–M18, dependencies, and acceptance gates. The pre-development/setup baseline is committed as `7b80b2e`; M01 restores the production verification baseline with [recorded evidence](docs/implementation-evidence.md). Feature implementation starts at M02 and remains pending.

The [pre-development handoff](docs/pre-development/README.md) separates prepared work from approvals, estimates, and business tests still to come. `npm run check:handoff` validates the P0/UAT mapping, translation key/placeholder parity, and local references; it does not claim product acceptance coverage.
