# Task Management App

[![CI](https://github.com/hiIamShiba/task-management-app/actions/workflows/ci.yml/badge.svg)](https://github.com/hiIamShiba/task-management-app/actions/workflows/ci.yml)
![Next.js 16](https://img.shields.io/badge/Next.js-16-black?logo=next.js)
![React 19](https://img.shields.io/badge/React-19-149eca?logo=react)
![TypeScript 5.9](https://img.shields.io/badge/TypeScript-5.9-3178c6?logo=typescript)
![PostgreSQL 18](https://img.shields.io/badge/PostgreSQL-18-4169e1?logo=postgresql&logoColor=white)
![Tailwind CSS v4](https://img.shields.io/badge/Tailwind_CSS-v4-06b6d4?logo=tailwindcss&logoColor=white)

A production-grade, bilingual (English / Vietnamese) personal task management web application engineered with **Next.js 16**, **TypeScript**, and **PostgreSQL 18**. Built with a defense-in-depth security model, a supervised durable background worker, timezone- and DST-safe recurrence scheduling, encrypted Web Push reminders, and a full 3-tier automated test suite.

---

## Key Features

- **Workspace & Task Hierarchy:** Protected personal **Inbox**, custom lists with transactional cascade deletion, inline quick-add and full unified task editor, nested subtasks with atomic subtree completion/moves, and session-expiry draft recovery.
- **Planning, Discovery & Dashboard:** Dedicated **Inbox**, **Today**, **Upcoming**, **Overdue**, and **Completed** views; combined search, priority/status/date filters persisted in the URL; deterministic sorting with HMAC-signed cursor pagination; and an owner-scoped Dashboard with live active, completed, and overdue metrics.
- **DST-Safe Deadlines & Recurrence:** Date-only and timezone-aware timed deadlines built on the TC39 **Temporal API** (`temporal-polyfill`). Weekly (1/2/3-week ISO Monday anchors) and monthly (days 1–31 with explicit skip vs. last-day-of-month policies and short-month deduplication) recurring series with cloned template subtasks, immutable slot ledgers, and bounded backlog catch-up.
- **Notifications & Durable Automation:** Multi-offset timed deadline reminders, configurable **Daily Summary** digests in the in-app Notification Center, and opt-in encrypted **Web Push** notifications—driven by a crash-recoverable Node.js automation worker.
- **Bilingual & Accessible UI:** Full English and Vietnamese localization parity across UI, validation errors, emails, and notifications; light/dark semantic palettes; responsive layouts verified at desktop, tablet (`768px`), and mobile (`360px`) widths with keyboard navigation and WCAG 2.2 AA contrast checks.

---

## Architecture & Engineering Highlights

```mermaid
flowchart LR
  Browser["Browser / Service Worker\n(Next.js 16 + React 19)"]
  Web["Web & API Server\n(/api/v1 — 20 routes, 38 ops)"]
  DB[("PostgreSQL 18\n21 app tables · 12 migrations\nRuntime, Migrator & Verifier roles")]
  Worker["Supervised Durable Worker\n(SKIP LOCKED · Lease Recovery)"]
  Mail["Transactional Email\n(Resend / Local Capture)"]
  Push["Web Push Delivery\n(VAPID · AES-256-GCM)"]

  Browser <-->|HTTPS · Cookie Session · CSRF · ETag| Web
  Web <-->|task_app_runtime| DB
  Worker <-->|Owner Locks & Transactional Outbox| DB
  Worker -->|Idempotency-Key| Mail
  Worker -->|Encrypted Device Keys| Push
  Push -.->|Background Notification| Browser
```

### Technical Depth

- **Relational Integrity & Least Privilege:** 21 application tables across 12 forward-only SQL migrations (`node-pg-migrate`) with separate `task_app_migrator` and `task_app_runtime` roles and a dedicated `task_app_verifier` login for authenticated release checks. Composite owner-scoped foreign keys (`(list_id, user_id)`, `(parent_task_id, user_id, list_id)`) prevent cross-owner/IDOR links at the database level, paired with triggers enforcing Inbox immutability, cycle prevention, and optimistic concurrency (`ETag` / `If-Match`).
- **Defense-in-Depth Authentication & Cryptography:** Node 24 built-in **Argon2id** password hashing (`m=19456, t=2, p=1`, bounded concurrency, constant-time verification), opaque SHA-256-hashed rotating sessions (24h idle / 7d absolute expiry), CSRF double-submit + exact-origin checks, PostgreSQL-backed rate limiting, non-enumerating auth responses, and **AES-256-GCM** encryption at rest for both the email outbox and Web Push subscriptions (with zero-downtime versioned key rotation via `npm run push:rotate-keys`).
- **Crash-Safe Durable Worker:** Single supervised Node.js worker (`workers/automation.ts`) using PostgreSQL advisory owner locks, `SKIP LOCKED` lease claiming, expired-lease recovery, and committed provider handoff guards to eliminate race conditions between concurrent list deletion, recurrence materialization, and push/email dispatch. Outbound Resend and Web Push HTTP transports reject private IPs and redirects to prevent SSRF.
- **Contract-First API & Quality Gates:** All `/api/v1` payloads are validated with **Zod v4** and verified against a generated OpenAPI specification ([`docs/openapi.json`](docs/openapi.json)) on every CI run, alongside automated EN/VI catalog parity and link integrity checks (`npm run check:handoff`).

---

## Tech Stack

| Layer                  | Technologies                                                                         |
| ---------------------- | ------------------------------------------------------------------------------------ |
| **Frontend**           | Next.js 16 (App Router), React 19, TypeScript 5.9, Tailwind CSS v4                   |
| **Backend & API**      | Next.js Route Handlers (`/api/v1`), Zod v4, OpenAPI 3, TC39 Temporal API             |
| **Database**           | PostgreSQL 18, `pg`, `node-pg-migrate` (12 forward-only SQL migrations)              |
| **Background & Comms** | Supervised Node.js 24 Worker, Web Push (`web-push` VAPID), Resend / Local Outbox     |
| **Testing & QA**       | Vitest (unit & disposable-DB integration), Playwright (Chromium, Firefox, WebKit)    |
| **Infrastructure**     | Docker (multi-stage build), Docker Compose, GitHub Actions CI & Release Verification |

---

## Quick Start

### Prerequisites

- **Node.js** `>=24.11.0 <25` and **npm** `11.x` (see `.nvmrc`)
- **Docker Desktop** with the Linux container engine running (for local PostgreSQL 18)

### Local Setup

```sh
# 1. Install pinned dependencies and generate local .env secrets
npm ci
npm run setup

# 2. Start PostgreSQL 18 (published on localhost:5433), provision least-privilege roles, and migrate
npm run db:up
npm run db:provision
npm run db:migrate

# 3. Start the Next.js development server
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) to register an account and sign in, or visit [http://localhost:3000/preview](http://localhost:3000/preview) to explore the bilingual UI shell with sample data.

> **Note:** `npm run setup` creates `.env` from [`.env.example`](.env.example) and generates unique local `AUTH_SECRET` and `MAIL_OUTBOX_KEY` values automatically. Never commit `.env`. On Windows environments where Turbopack's CSS subprocess exits early, run `npm run dev -- --webpack` (production builds use `next build --webpack`).

### Running the Automation Worker & Local Recovery

Start the durable worker in a second terminal to materialize recurring tasks, generate Daily Summaries, and dispatch transactional mail/push notifications:

```sh
npm run worker:run
```

- **Local Password Recovery:** Request a reset on `/forgot-password`; captured emails are written as JSON files under `.local-mail/`. See [`workers/README.md`](workers/README.md) for worker recovery commands.
- **Web Push Notifications:** Configure VAPID and encryption keys in `.env` (see [`workers/README.md`](workers/README.md#deadline-push)), then opt in per device under **Settings → Notifications**.
- **Stopping Database Services:** Run `npm run db:down` to stop PostgreSQL while retaining the local data volume. See [`database/README.md`](database/README.md) for custom connections.

---

## Verification & Benchmarks

### Running Quality Gates & Test Suites

```sh
# Static checks: ESLint, Next route types + strict tsc, handoff/i18n parity, OpenAPI drift, Prettier
npm run check

# Unit tests: API contracts, calendar/DST fixtures, recurrence rules, push & mail providers
npm run test:unit

# Integration tests: spins up and tears down disposable PostgreSQL 18 databases per run
npm run test:integration

# End-to-end tests: builds production bundle and runs Playwright across desktop, tablet & 360px mobile
npx playwright install chromium
npm run test:e2e
```

GitHub Actions (`.github/workflows/ci.yml`) provisions PostgreSQL 18 and runs the full `check`, unit, integration, and production browser suites on every push and pull request.

### Local Performance & Recovery Benchmarks

Measured on a production build over loopback against PostgreSQL 18 (1,121 tasks across 5 lists, including a 121-node subtask tree, 4 concurrent clients, 80 samples/op; full methodology in [`docs/m16-release-verification.md`](docs/m16-release-verification.md) and [`docs/m17-deployment-operations.md`](docs/m17-deployment-operations.md)):

| Benchmark                                                                 |                               Measured Result |
| ------------------------------------------------------------------------- | --------------------------------------------: |
| Task CRUD latency (Read / Update / Delete / Create p95)                   |                  15.8 / 35.7 / 39.9 / 40.8 ms |
| 121-node subtask tree (Read / Atomic Complete)                            |                             6.7 ms / 170.6 ms |
| 100+ slot recurrence catch-up (bounded batch)                             |            612 ms first batch, 9 ms retry lag |
| Backup & isolated DB restore drill (`pg_dump` + `psql` + worker recovery) | 179 ms dump / 370 ms restore / 81 ms recovery |

---

## Deployment & Operations

The application ships as a single multi-stage container image ([`Dockerfile`](Dockerfile)) supporting three operational roles defined in [`compose.production.yaml`](compose.production.yaml):

1. **One-shot Migration:** `npm run db:migrate` (`task_app_migrator` role)
2. **Stateless Web Server:** `npm run start` (`task_app_runtime` role, exposing `/api/health` and `/api/ready`)
3. **Supervised Worker:** `npm run worker:run` (`task_app_runtime` role, 30s graceful `SIGTERM` shutdown, periodic `WORKER_HEARTBEAT` logs)

Additional operator scripts:

- `npm run ops:status -- --strict` — inspects queue age, stale handoff guards, and unknown delivery states
- `npm run ops:restore-drill` — executes an end-to-end disposable migration, `pg_dump`, clean restore, and expired-lease recovery drill
- `npm run smoke:deploy -- https://<origin>` — verifies live HTTPS health, readiness, `Secure`/`HttpOnly` cookies, auth boundaries, and service worker headers
- `npm run push:rotate-keys` — re-encrypts stored Web Push subscriptions under the active key version

---

## Project Layout

| Path              | Responsibility                                                                |
| ----------------- | ----------------------------------------------------------------------------- |
| `src/app/`        | Next.js App Router pages and `/api/v1` route handlers                         |
| `src/components/` | Accessible workspace, task editor, recurrence, dashboard, and account UI      |
| `src/contracts/`  | Zod v4 request/response schemas and OpenAPI generator definitions             |
| `src/messages/`   | Runtime English & Vietnamese catalogs, formatters, and parity tests           |
| `src/recurrence/` | Pure Temporal-based weekly & monthly calendar calculation modules             |
| `src/server/`     | Server-only services, repositories, auth/crypto, mail, push, and worker logic |
| `database/`       | Physical schema, least-privilege role provisioning, and 12 SQL migrations     |
| `workers/`        | Supervised automation loop, mail dispatcher, handoff recovery, key rotation   |
| `tests/`          | Unit, disposable-DB PostgreSQL integration, and Playwright E2E test suites    |
| `scripts/`        | Environment setup, OpenAPI sync, smoke checks, ops status, and restore drills |
| `docs/`           | Requirements, OpenAPI spec, architecture evidence, and operational runbooks   |

### Key Documentation

- [Physical Schema & Invariants](database/schema.md) · [API Foundations](docs/api-foundations.md) · [OpenAPI Spec](docs/openapi.json)
- [Durable Worker Protocol](docs/m11-worker-spike.md) · [Worker Operations & Web Push](workers/README.md)
- [Release Verification & Benchmarks](docs/m16-release-verification.md) · [Deployment & Recovery Runbook](docs/m17-deployment-operations.md)
- [Cloudflare Pages Release Plan](docs/cloudflare-pages-release-plan.md) · [Production Security Audit](docs/production-security-audit.md)
- [Requirements Baseline](docs/planning-documentation/00_README.md) · [Implementation Evidence](docs/implementation-evidence.md) · [Release Handover Notes](docs/m18-release-notes.md)
