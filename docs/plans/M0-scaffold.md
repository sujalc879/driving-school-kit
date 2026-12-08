# M0: Run the driving school app on a browser and phone

This ExecPlan is a living document maintained per docs/PLANS.md.

## Purpose / Big Picture

Someone trying the kit can start one development stack, open the Expo app in a browser or on a phone, and see `API: ok` when the API can reach both PostgreSQL and Redis. A developer can also see a background job finish and use one command to check all six packages. This is the first runnable milestone. School logins and business data come in later milestones.

## Progress

- [x] (2026-12-07 23:23 IST) Inspected the kit and recorded the starting verification error. Wrote `docs/plans/M0-scaffold.md`, the only file touched in planning.
- [x] (2026-12-07 23:35 IST) Owner approved implementation and the four Expo runtime packages. Added them to the approved list in `docs/DECISIONS.md`.
- [x] (2026-12-07 23:38 IST) Built the root workspace, CI, manifests/configs for all six packages, and `packages/shared/src/time{,.test}.ts`. Node 26.14.0 LTS, pnpm 9.15.9, Turbo 2.11.14, TypeScript 5.9.3, Biome 2.6.10 and Vitest 4.1.12. The clock test first failed to import the missing helper, then all five cases passed. First `pnpm verify` gate green across six packages.
- [x] (2026-12-07 23:41 IST) Added the Fastify server and health route/tests in `apps/api`, private PostgreSQL probe in `packages/db`, shared contract and error code in `packages/shared`, and their manifests/lockfile entries. Three readiness cases passed with real service access. Full `pnpm verify` passed (8 tests).
- [x] (2026-12-07 23:44 IST) Implemented `apps/worker/src/{heartbeat,heartbeat.test,index}.ts` and updated its manifest and lockfile. The real Redis test registered the scheduler twice, observed one scheduler and a completed job. Full `pnpm verify` passed (9 tests).
- [x] (2026-12-07 23:46 IST) Integrated the SDK 58 Router template, guidance, health screen, tests and package config under `apps/app`; updated the lockfile. Two app tests passed and the full `pnpm verify` passed (11 tests).
- [x] (2026-12-07 23:55 IST) Opened the live Expo URL in Chrome. Its rendered body text was exactly `API: ok`. After restarting the stack the worker resumed processing heartbeats.
- [x] (2026-12-08 19:50 IST) Confirmed `API: ok` in a native Android text view on the physical Moto G54 using Expo Go 58.0.6. Reran `pnpm verify` with real PostgreSQL and Redis. All 12 tests passed. Updated this plan.
- [x] (2026-12-07 23:48 IST) Frozen install and all six package builds passed. Added a real PostgreSQL pool shutdown test in `packages/db/src/health.test.ts` and root TypeScript config cache invalidation in `turbo.json`. Full local `pnpm verify` passed (12 tests). A clean Linux replay passed the frozen install and CI verification against real services on ports 5432 and 6379. Updated the quick start and the architecture’s System overview.
- [x] (2026-12-08 19:59 IST) Updated `apps/worker/src/{index,heartbeat}.ts` to emit fixed diagnostics and added `apps/worker/src/index.test.ts` for a rejected startup carrying Redis command arguments. `pnpm verify` passed 13 tests.
- [x] (2026-12-08 20:01 IST) Updated `apps/app/app/index.tsx`, `apps/app/package.json`, `pnpm-lock.yaml` and `docs/ARCHITECTURE.md` for offline recovery. The rendered-screen regression in `apps/app/src/api/health-screen.test.ts` observed a paused query, the offline label and a successful automatic retry. `pnpm verify` passed 14 tests.
- [x] (2026-12-08 20:02 IST) Updated `apps/api/src/server.ts`, `packages/shared/src/errors.ts`, `packages/shared/src/contract/{errors,health,index}.ts` and `docs/ARCHITECTURE.md` for the 404 envelope. `apps/api/src/server.test.ts` failed with Fastify's default body before the fix. `pnpm verify` passed 15 tests afterward.
- [x] (2026-12-08 20:03 IST) Corrected the generated guidance in `apps/app/AGENTS.md` to point to `apps/app/app/`. `pnpm verify` passed 15 tests.
- [x] (2026-12-08 20:04 IST) Documented `EXPO_OFFLINE` in `.env.example`. Checked the SDK's parser with the example value (offline mode off) and with `1` (on). The fifth `pnpm verify` gate passed all 15 tests.
- [x] (2026-12-09 00:20 IST) Hosted CI passed for PR #1 against `main` at head `773738c`. [GitHub Actions run 48134854335](https://github.com/sujalc879/driving-school-kit/actions/runs/48134854335)

## Surprises & Discoveries

The pre-PR review found that an uncaught Redis authentication error included command arguments in stderr. It also observed a paused health query with a pending status and a default Fastify 404 with a string-valued `error`.

At the start of M0, the kit already had healthy-service checks in `docker-compose.yml`, role and database creation in `docker/postgres/init/01-roles.sql`, and port and driver settings in `.env.example`. The first root `pnpm verify` exited 1 with `ERR_PNPM_NO_IMPORTER_MANIFEST_FOUND`. The workspace manifests and lockfile were absent. The original CI workflow started both services and included Prisma and Chromium steps for later milestones.

`apps/app` already contains project-specific instructions. The Expo generator needs an empty destination so a fresh template can be compared and merged without losing those instructions.

The Expo SDK-compatible dependency set passed `expo install --check`. pnpm reports one transitive peer version warning for `@react-native/metro-config` (0.88.2 resolved, 0.88.1 requested). The web production bundle and scratch native exports succeeded.

The initial Expo Go installation attempts lost the USB connection during APK transfer. Transferring the official SDK 58 APK over the local Wi-Fi network succeeded. Its SHA-256 matched the published digest on both the laptop and the phone before installation.

## Decision Log

- **Read device connectivity for the health screen (2026-12-08).** The approved `expo-network` module reports whether the device is connected on Android, iOS and web. Use that signal so a local API can recover over Wi-Fi even when the network has no public internet access.
- **Restore deferred CI steps at their owning milestones (2026-12-07).** M1 must restore Prisma generation and migration in CI (`pnpm db:generate` and `pnpm db:migrate`). M5, the first PDF milestone, must restore the Playwright Chromium installation.

- **Reuse the kit's services and CI bootstrap (2026-12-07).** Local Compose publishes PostgreSQL on 54329 and Redis on 63799. CI exposes 5432 and 6379. Reading connection URLs from the environment lets the same tests exercise both setups.
- **Use a non-tenant readiness probe (2026-12-07).** A fixed `SELECT 1` as `app_user` checks PostgreSQL without reading a school table. A Redis `PING` checks the queue service. M1 introduces Prisma, tenant transactions and migrations under ADR-019. All five `db:*` commands will identify themselves as M1 stubs in M0.
- **Use one recurring heartbeat (2026-12-07).** One BullMQ scheduler with a stable identifier runs an empty job every 30 seconds. A log written by its processor proves the worker consumed a job. Restarting the worker must reuse the same schedule.
- **Select tool versions at implementation (2026-12-07).** Pin the then-current Node LTS, pnpm version and resolved dependency versions in the workspace and lockfile. Generate the latest stable Expo Router scaffold in a temporary directory and keep only the pieces needed for native and web. The dependency approval below applies to adding direct runtime packages.

## Outcomes & Retrospective

The root development command starts the API, worker and Expo together. Chrome and the physical Moto G54 both displayed `API: ok` during the original scaffold check. A clean Linux container also ran the CI install and verification commands with PostgreSQL and Redis. The review added coverage for safe worker failure, recovery from a lost network connection and the API's 404 response. Updated Expo bundles exported for web, Android and iOS. The successful hosted run on PR #1 completed the final M0 acceptance check.

All five review fixes passed their individual verification runs against local PostgreSQL and Redis. The final run passed lint, all six package typechecks and 15 tests.

## Context and Orientation

`docs/ARCHITECTURE.md`, “System overview”, puts the Expo client in front of the Fastify API. The API uses PostgreSQL for storage and Redis for queues. A separate BullMQ worker consumes jobs. In later milestones an outbox records a pending external action in the same transaction as the business change and enqueues it after commit. The M0 heartbeat is infrastructure-only and carries no school data.

`docs/BUILD_GUIDE.md`, “M0 · Scaffold and tooling”, defines the web, phone and CI checks. In `docs/DECISIONS.md`, ADR-001–005, ADR-011–012 and ADR-019 establish the workspace, API, clients, database, queues, tests and formatting. ADR-019 replaces the ORM part of ADR-003 with Prisma and retains row-level security (PostgreSQL policies that restrict rows by school). ADR-006–010 and ADR-013 describe later features and hosting. ADR-009 is proposed and has no bearing on this scaffold.

The root `AGENTS.md` and `apps/api/AGENTS.md`, `apps/worker/AGENTS.md`, `apps/app/AGENTS.md` and `packages/db/AGENTS.md` govern their respective directories. For M0, use strict TypeScript and ES modules, shared Zod contracts, real local services for integration tests and the injectable shared clock for business time. Keep external drivers fake or local. The existing `.github/workflows/ci.yml` runs on pull requests and pushes to `main`. The local database bootstrap runs once when a fresh Compose volume is initialized.

## Plan of Work

**Workspace and clock.** Add root `package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `.nvmrc`, `tsconfig.base.json`, `turbo.json` and `biome.json`. Create private manifests and package TypeScript configurations in `apps/api`, `apps/worker`, `apps/app`, `packages/db`, `packages/shared` and `packages/integrations`. Give each package working build, typecheck and test commands. Use Vitest for package tests. Only packages with no behavior yet may pass with no tests. Add the clock and its first real tests in this step. Keep the TypeScript library exports usable by the Node processes, Vitest and Expo's bundler from a clean checkout. Root `build` must build dependencies before consumers.

Configure `dev` to start the API, worker and Expo development processes together with watch enabled. Start Expo with `expo start --web --lan` and keep its URL and QR visible. Load root `.env` for local commands, preserve explicit shell/CI settings, and configure Turbo to pass the environment each task needs. Disable Turbo caching for service-dependent tests so verification checks the running services. Implement `lint`, `typecheck`, `test` and `verify` (all three in order). Expose the five database script names below as harmless commands that print their M1 status. Update the existing CI job to use `.nvmrc` and the pinned pnpm version, retain service health checks and role bootstrap, and run the frozen install and verification. Defer Prisma operations to M1 and the browser download to the first PDF tests.

In `packages/shared/src/time.ts`, implement the real clock, the development override and the test hook. Derive the business date in Asia/Kolkata even if the host uses UTC. Accept an ISO instant with an explicit offset or `Z`; a blank development override uses real time and a malformed nonblank one produces a clear configuration error. Ignore the override outside development. Keep the override server-side. Add `packages/shared/src/time.test.ts` and run it before moving on.

**API readiness.** Define the health response in `packages/shared/src/contract/health.ts` and export it through `@ds/shared/contract`. Keep the PostgreSQL pool private in `packages/db/src/health.ts`. Wire its probe and a Redis client into `apps/api/src/server.ts`; use `apps/api/src/index.ts` as the listening entry point. Register public `GET /health` with bounded connection and query timeouts. Return 200 only when both probes succeed. Return a bounded 503 with the shared error shape when either is unavailable, including after startup. Close clients when Fastify closes. Bind the development API to `0.0.0.0` and allow the configured `APP_URL` origin so the browser and a phone can reach it. Test through Fastify's in-process `app.inject()` in `apps/api/src/modules/health/health.test.ts`.

**Worker heartbeat.** In `apps/worker/src/heartbeat.ts` register the BullMQ scheduler, queue and processor on the configured Redis connection. Start them in `apps/worker/src/index.ts`. Log `heartbeat processed` on execution and retain a bounded job history. On shutdown close the worker, queue and owned connections. In `apps/worker/src/heartbeat.test.ts` use a unique test queue on the local Redis, register twice, assert one scheduler and observe a job complete within a bounded wait. Close and clean up only that test's queue.

**Expo client.** Generate into scratch space as described below. Merge the selected Router entry point, app config and required assets into `apps/app`, retaining the `@ds/app` manifest name and workspace scripts. Preserve `apps/app/AGENTS.md` first and append generated guidance once under `## Expo defaults` if present. Leave generated `CLAUDE.md` and `.claude/` in scratch space. Set web output to `single`. Use `apps/app/app/_layout.tsx` and `apps/app/app/index.tsx` as the minimal Router layout and screen. In `apps/app/src/api/health.ts`, fetch from `process.env.EXPO_PUBLIC_API_URL` and parse the response with the shared contract. Render loading, `API: ok`, and an unavailable state. Exercise valid, unavailable and malformed responses in `apps/app/src/api/health.test.ts` without an external network call. Point the app's build script at a web export. Keep device access to the API independent of browser CORS and keep server credentials out of the app bundle.

## Concrete Steps

Run these commands from the repository root when implementing the approved plan. Start with `nvm install --lts`, record its exact Node version in `.nvmrc` and the matching root `engines.node`, and enable pnpm with Corepack. Pin pnpm in the root `packageManager` field before generating the lockfile. Once the manifests exist, prepare the local development environment:

```sh
nvm use
command -v corepack >/dev/null || npm install --global corepack
corepack enable
test -f .env || cp .env.example .env
docker compose up -d --wait
docker compose ps
pnpm install
pnpm -r list --depth -1
pnpm --filter @ds/shared test
pnpm verify
```

Expect two healthy services, all six named workspace packages, passing clock tests and a zero exit from verification. For the API and worker steps, run `pnpm --filter @ds/api test` and `pnpm --filter @ds/worker test` respectively, then `pnpm verify` after each step.

For the app step, inspect the stable release and generate the template outside the checkout:

```sh
pnpm view expo version
expo_stage=$(mktemp -d)
pnpm dlx create-expo-app@latest "$expo_stage/driving-school" --template default --no-install
```

Inspect the generated manifest and Router files. If the default template targets an older SDK during a release transition, select the generator's stable template for the resolved Expo SDK. Record the SDK and generator versions in this plan. Review direct dependencies against the approved list before copying the scaffold. Install native dependencies with `npx expo install` from `apps/app`, using Expo's SDK-compatible versions. Update the root lockfile with `pnpm install`. From the root, run:

```sh
pnpm --filter @ds/app test
pnpm install --frozen-lockfile
pnpm build
pnpm verify
pnpm dev
```

Expect a web bundle, passing lint/typecheck/tests, the Expo development URL and QR code, and a processed heartbeat within 60 seconds. With `pnpm dev` running, use a second terminal at the root for `curl -i http://localhost:4000/health`. Stop the development processes with Ctrl-C after the browser and phone checks.

## Validation and Acceptance

**Workspace and clock.** The observed pre-change `pnpm verify` failure must become a zero exit on a fresh install. `pnpm --filter @ds/shared test` must run the named case `uses the next Kolkata date at 18:30 UTC`. First run that test before implementing the helper and record its failure. With `2026-12-07T18:29:59Z` it must return `2026-12-07`, and one second later `2026-12-08`. Cover a blank override, an invalid development override, the production guard and reset of the injected clock. To check the development override by hand after building the packages, run:

```sh
NODE_ENV=development CLOCK_OVERRIDE=2026-12-07T18:30:00Z pnpm --filter @ds/api exec tsx -e 'import { today } from "@ds/shared/time"; console.log(today())'
```

Expect `2026-12-08`. Running `pnpm db:reset` in M0 should print that database operations arrive in M1 and exit without touching either database.

**API and worker.** `pnpm --filter @ds/api test` must pass `returns 200 when PostgreSQL and Redis respond`, `returns 503 when PostgreSQL is unavailable` and `returns 503 when Redis is unavailable`. The successful case uses `TEST_DATABASE_URL` for `driving_school_test` as `app_user` and the real Redis. Exercise each failure in an isolated app instance with only that dependency pointed at an unreachable loopback port. The other service stays healthy. The manual curl command must show HTTP 200 and `{"status":"ok"}`. `pnpm --filter @ds/worker test` must pass `processes a heartbeat and registers its scheduler once`. During `pnpm dev`, confirm the worker logs a completion and continues processing after a restart.

**Web and physical phone.** Open the web URL printed by Expo, matching the origin in `APP_URL`. The page must display exactly `API: ok` after a successful request. For the phone, set `EXPO_PUBLIC_API_URL` in root `.env` to `http://<laptop-LAN-IP>:4000`, restart `pnpm dev`, join the same Wi-Fi, and scan the QR with the Expo client compatible with the selected SDK. The phone must display the same text. The app test `shows unavailable for a failed or malformed health response` must also pass. There are no seed logins in M0.

With the health screen open, go offline, then reconnect. Expect “Offline — will retry”, followed by `API: ok` without pressing Retry. The app regression test `shows a paused health check and recovers automatically on reconnect` renders the screen through both states with a simulated connectivity change and a local fetch stub.

With the API running, `curl -i http://localhost:4000/v1/missing` must return HTTP 404 and `{"error":{"code":"NOT_FOUND","message":"Route not found","details":{}}}`. From the repo root, run `pnpm --filter @ds/api test src/server.test.ts` to check this without a listening HTTP server. Before the handler was added the same test received `"error":"Not Found"`.

**CI.** On a fresh checkout the frozen install and `pnpm verify` must succeed against CI's service ports with fake/local drivers and no external credentials. When the owner publishes a pull request, the existing GitHub Actions `CI` workflow's `verify` job must turn green. Record its run URL and conclusion. The plan authorizes no commit, push or PR. Record any unobserved device or hosted run as pending.

## Idempotence and Recovery

`docker compose up -d --wait`, a frozen install, builds, checks and worker restarts are repeatable. Retain an existing `.env` and the PostgreSQL volume. If a service is unhealthy, inspect `docker compose logs postgres redis` and restart the affected service. The bootstrap SQL creates roles and databases on an empty volume. Replaying it on an initialized database can fail on existing roles. M0 has no migration to apply or roll back. A failed install can be retried with the pinned tools after fixing the reported cause.

For a partial Expo generation, create a fresh temporary destination and compare it to the files already merged. Preserve local edits and merge generated instructions only once. Restore the prior LAN URL in `.env` after device testing if needed. Close services with `docker compose stop` when finished using them.

## Artifacts and Notes

The initial `pnpm verify` failed with `ERR_PNPM_NO_IMPORTER_MANIFEST_FOUND`. The final local build and verification each reported six successful Turbo tasks. Vitest passed five clock cases, three API cases, two app cases, one database shutdown case and one Redis scheduler case. The clock command printed `2026-12-08` for `2026-12-07T18:30:00Z`. The M0 database reset stub printed its M1 notice.

Chrome loaded `http://localhost:8081` and rendered `API: ok`. The live API returned HTTP 200 with `{"status":"ok"}`. After restarting the development stack the worker logged `heartbeat processed` again. Expo printed a scannable terminal QR code and the web URL `http://localhost:8081`. Generated with create-expo-app 5.1.10, the app uses Expo 58.1.1 and Expo Router 58.0.34. The production web bundle contains 934 modules.

For the Linux replay, a fresh Node 26.14.0 container installed the frozen lockfile with pnpm 9.15.9 and ran `pnpm verify` against the test database as `app_user` and the Redis service. No local `.env` file or preinstalled workspace modules were present.

GitHub Actions recorded `success` on attempt 1. Both `pnpm install --frozen-lockfile` and `pnpm verify` passed. [Hosted verify job](https://github.com/sujalc879/driving-school-kit/actions/runs/48134854335/job/147720486514)

On 8 Dec 2026 the Moto received HTTP 200 and `{"status":"ok"}` from the laptop over Wi-Fi. ADB opened the Expo Go project using the same LAN URL encoded by the QR code. Metro bundled for Android, and the device's UI hierarchy showed a visible `android.widget.TextView` containing `API: ok`.

The post-review export produced bundles for web (938 modules), Android (1,274) and iOS (1,280). The offline regression rendered the web screen and used a simulated device connectivity change. The worker entry-point test injected a rejected startup containing synthetic Redis command arguments and asserted the diagnostic and exit status. A separate process check against local Redis confirmed exit code 1, the fixed diagnostic and the absence of the disposable credential in stdout and stderr.

## Interfaces and Dependencies

The root commands are `dev`, `build`, `lint`, `typecheck`, `test`, `verify`, `db:generate`, `db:migration:new`, `db:migrate`, `db:seed` and `db:reset`. Each of `@ds/api`, `@ds/worker`, `@ds/app`, `@ds/db`, `@ds/shared` and `@ds/integrations` exposes `build`, `typecheck` and `test`. Local workspace dependencies use `workspace:*`.

`@ds/shared/time` exports `now(): Date`, `today(): string` (Kolkata `YYYY-MM-DD`) and `setTestNow(iso: string | null): void` for tests, with `null` restoring the real clock. `@ds/db` exposes `createDatabaseHealthProbe(databaseUrl: string): { check(): Promise<void>, close(): Promise<void> }`. The API exports `buildApp(): FastifyInstance` with configuration resolved per instance. The public route accepts no input. `@ds/shared/contract` exports `healthResponseSchema` for `{ status: "ok" }`. The failure contract is HTTP 503 with `{ error: { code: "SERVICE_UNAVAILABLE", message: "Service unavailable", details: {} } }`, with the code defined in `@ds/shared/errors`. The `heartbeat` queue, job and scheduler use the name `heartbeat` and an empty payload.

Reuse `NODE_ENV`, `CLOCK_OVERRIDE`, `DATABASE_URL`, `TEST_DATABASE_URL`, `REDIS_URL`, `API_PORT`, `APP_URL` and `EXPO_PUBLIC_API_URL` from `.env.example`. The example documents the Expo CLI switch `EXPO_OFFLINE=0`. Set it to `1` to skip the CLI's online checks. Preserve `WHATSAPP_DRIVER=fake`, `PUSH_DRIVER=fake` and `STORAGE_DRIVER=local` for tests.

The app uses the SDK-compatible `expo-network` module to observe connectivity. `jsdom` and `@types/react-dom` are development dependencies for the rendered-screen test. The shared contract exports `notFoundResponseSchema`, and `@ds/shared/errors` exports `NOT_FOUND`.

Approved tooling covers `typescript`, `turbo`, `@biomejs/biome`, `vitest`, `tsx`, `@types/node`, `@types/pg` and `dotenv-cli` for compilation, task orchestration, checks and local environment loading. Use `fastify`, `fastify-type-provider-zod`, `zod` and `@fastify/cors` for the API and shared contract, `pg` for the database probe, and `bullmq` and `ioredis` for the heartbeat and Redis probe. Use the approved `expo`, `expo-router` and SDK-compatible Expo packages for the client.

**Owner approval recorded on 2026-12-07.** The approved production dependency table now includes `react`, `react-native`, `react-dom` and `react-native-web`. The first two run the native UI and the latter two render it on web. Check any other indispensable direct dependency from the generated manifest against that list and raise it by name before adding it. Omit optional template demo packages.

Revision on 2026-12-08. The owner requested five review fixes with a full local verification after each. Hosted CI still awaits the owner's PR.
