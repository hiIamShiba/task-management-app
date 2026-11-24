# Task Management App

Personal task management web app based on the [requirements baseline](docs/planning-documentation/00_README.md). Manage tasks and subtasks in personal lists, plan deadlines in Today and Upcoming, and find tasks by search and filters. The workspace and account settings are available in Vietnamese and English.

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

Open [localhost:3000](http://localhost:3000) to register and sign in. The [shell preview](http://localhost:3000/preview) uses sample data and works with `npm run dev -- --webpack` after installing dependencies. Setup creates or upgrades `.env` and generates separate local `AUTH_SECRET` and `MAIL_OUTBOX_KEY` values when missing. If you change the host or port, set `APP_ORIGIN` to match the address you use in the browser. Docker publishes PostgreSQL on localhost:5433. See [database setup](database/README.md) for custom connections. Keep `.env` out of Git.

`npm run db:down` stops services and retains the volume. For Docker errors, start Docker Desktop's Linux engine and rerun `npm run db:up`. M02 adds seven application tables and a versioned migration; runtime and migration roles are separate.

Run `npm run worker:run` in a second terminal to generate weekly and monthly occurrences, create Daily Summaries, and capture account mail locally. To test account recovery, choose **Forgot password?** on the login page and open the reset link in the matching JSON capture under `.local-mail/`. [Worker commands and recovery](workers/README.md)

Open **Notifications** to read Daily Summaries and edit their local delivery time. Configure Web Push for the app and worker, then enable browser notifications on each device for timed task reminders or optional Daily Summary push. [Web Push configuration](workers/README.md#deadline-push)

## Verification

```sh
npm run check
npm run test:unit
npm run test:integration
npx playwright install chromium
npm run test:e2e
```

`check` runs ESLint, route type generation, strict TypeScript, handoff validation, generated OpenAPI drift checks, and Prettier. `test:unit` covers API, environment, and localization contracts plus fixed calendar fixtures for midnight and DST. `test:integration` and `test:e2e` each provision and remove a disposable local PostgreSQL database. The browser suite checks accounts, tasks, and lists on a production build at 360px, 768px, and desktop widths.

Production builds explicitly use Next.js's supported Webpack option. On the verified Windows environment, Turbopack's CSS subprocess exits before connecting, even after a clean install and outside the sandbox. Use a normal host terminal for build/browser and Docker checks: the restricted Codex sandbox also blocks a prerender directory operation and Docker access. Development still defaults to Turbopack; if it encounters the same subprocess error, use `npm run dev -- --webpack`. See [M01 evidence](docs/implementation-evidence.md) for diagnosis, exact results, and prerequisites.

Vitest uses UTC and separate unit and integration patterns. The GitHub Actions workflow supplies PostgreSQL 18 and runs both suites plus production browser checks. Hosted CI awaits a configured Git remote. Owner UAT is tracked in the implementation plan.

`npm run format` formats source, setup files, and handoff addenda. The original planning documents are excluded from automatic reformatting; their checklist/index have targeted handoff-status updates while confirmed decisions are preserved.

## Styling

Tailwind CSS v4 is configured through `postcss.config.mjs` and imported in `src/app/globals.css`. The shell uses semantic CSS properties for light and dark palettes. Keep shared element defaults in `@layer base` so utilities can override them. See the [official Next.js integration guide](https://tailwindcss.com/docs/installation/framework-guides/nextjs).

## Project layout

| Path                           | Responsibility                                                              |
| ------------------------------ | --------------------------------------------------------------------------- |
| `src/app/`                     | Next.js pages and `/api/v1` route adapters                                  |
| `src/server/`                  | Server-only application and data services                                   |
| `src/messages/`                | Runtime Vietnamese and English catalogs and formatters                      |
| `database/`                    | Physical schema, restricted-role provisioning, and versioned SQL migrations |
| `workers/`                     | Durable worker, account mail dispatcher, and handoff recovery               |
| `tests/e2e/`                   | Production browser checks for accounts, tasks, lists, and the shell         |
| `docs/planning-documentation/` | Product baseline and evidence-linked handoff checklist                      |
| `docs/pre-development/`        | Prepared engineering/UX/QA drafts and remaining approval/capacity inputs    |
| `docs/project-setup.md`        | Technical setup choices, review findings, and implementation gates          |

The SRS governs business behavior. The [physical schema](database/schema.md) and [API contracts](docs/api-foundations.md) describe the implementation, including HTTPS proxy and origin configuration.

Follow the [MVP v1 implementation plan](docs/mvp-v1-plan.md) for milestones and exit gates. [Implementation evidence](docs/implementation-evidence.md) records the completed milestones and their verification.

The [pre-development handoff](docs/pre-development/README.md) separates prepared work from approvals, estimates, and business tests still to come. `npm run check:handoff` validates the P0/UAT mapping, translation key/placeholder parity, and local references; it does not claim product acceptance coverage.
